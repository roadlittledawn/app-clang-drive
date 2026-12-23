# TDD: Clang Drive v1

| Field | Value |
|---|---|
| Owner | Clinton |
| Ticket | roadlittledawn/childhood-archive#1 |
| Requirements | [requirements.md](requirements.md) (Approved) |
| Status | Approved |
| Created | 2026-12-21 |

## Context

This is a new app: a private Google Drive/Dropbox replacement for the family.

- The **UI** is at `drive.clintonlangosch.com` on Netlify.
- The **backend** is an AWS Lambda service at `api.drive.clintonlangosch.com`.

Both live in the `app-clang-drive` repo. It reuses patterns from:

- **api-career-data / clang-auth:** Lambda behind an API Gateway HTTP API, GitHub Actions with OIDC, SAM (dev-standards' dedicated-service pattern).
- **web-app-health-dashboard:** npm workspaces with an `mcp-server/`, and clang-auth in a Next.js app on Netlify.
- **clang-photo-manager:** private S3 with presigned URLs, and Claude vision tagging.

Problem, goals and scope are in requirements.md. This doc covers how it's built.

## Goals and non-goals (design-level)

- **Goals:** every access decision goes through one tested function (N1). Bytes go straight between the browser and S3, never through Lambda (N2, R17). Search is one Atlas Search query that applies ranking and access filtering together (R40–R45). No long-lived AWS keys anywhere.
- **Non-goals:** custom ranking ML, multiple environments beyond prod and local (see Open questions), and anything listed under requirements' Out of scope. We don't design for future versioning beyond keeping S3 keys immutable, which makes versioning easy to add later.

## Technical solution

### Architecture

```mermaid
flowchart LR
  B[Browser<br/>Next.js UI on Netlify<br/>drive.clintonlangosch.com] -->|GraphQL, credentials: include| GW[API Gateway HTTP API<br/>api.drive.clintonlangosch.com]
  M[mcp-server<br/>local stdio] -->|Bearer token| GW
  GW --> API[Lambda: api<br/>Fastify + Mercurius]
  B -->|presigned PUT/GET| S3[(S3 bucket<br/>private, versioned)]
  API --> DB[(MongoDB Atlas<br/>+ Atlas Search)]
  API -->|presign, multipart| S3
  API -->|enqueue itemId| Q[[SQS: process-items<br/>+ DLQ]]
  Q --> P[Lambda: processor<br/>15 min, 3 GB]
  P --> S3
  P --> DB
  P -->|vision/PDF| C[Claude Haiku 5.5]
  EB[EventBridge Scheduler<br/>daily] --> J[Lambda: janitor]
  J --> S3
  J --> DB
  API -.verify JWT via JWKS.-> A[clang-auth]
```

**Repo layout:** npm workspaces:
- `web/`: Next.js on Netlify
- `api/`: the backend code for all three Lambdas, sharing one domain core
- `mcp-server/`
- `infra/`: SAM template, S3 bucket, the domain's certificate, the deploy role

That's one repo by choice. It departs from the "dedicated service = its own repo" default, which assumes the data is shared with other apps.

**Components**

- **web (Next.js App Router, Tailwind, Netlify):** UI only, with no server data access. Next.js `proxy.ts` redirects page loads without a valid `ca_access` cookie to clang-auth (R1). All data comes from the GraphQL API, the same one the MCP server uses.
- **api (Lambda, arm64, Node LTS):**
  - Fastify + Mercurius through `@fastify/aws-lambda`, behind an API Gateway HTTP API with the custom domain.
  - Holds all queries and mutations, presigning and access checks, plus the public-link REST routes (`/public/*`).
  - API Gateway has a 30 s integration timeout. Every operation is designed to finish in well under 1 s.
  - Runs locally as a plain Fastify server for development.
  - **One function for the whole API** ("Lambdalith"), not one per route, so there are fewer cold starts and one bundle.
  - **Tuned for cold starts:** 1 GB memory (more CPU, still inside the always-free allowance), a minified esbuild bundle, and heavy modules kept out of the API bundle (sharp, PDF and Office libraries live in the processor). The Mongo client and JWKS are created outside the handler and reused, with a small pool (`maxPoolSize` 5).
- **processor (Lambda, arm64):** text extraction, thumbnails, OCR, AI description and tags (R47–R51).
  - Fed by an **SQS queue**: batch size 1, visibility timeout longer than the function timeout, 3 receives, then a dead-letter queue.
  - The api enqueues `{ itemId }` once an upload is verified complete. A retry (R51) enqueues again.
  - Timeout 15 min. Memory 3 GB to start, tunable up to 10 GB.
- **janitor (Lambda, arm64):** EventBridge Scheduler triggers it daily. It purges trash older than 30 days (R26), removes stale `uploading` items, and reconciles `bytesUsed` weekly. Timeout 15 min.
- **mcp-server (local, stdio):** wraps the GraphQL API at `api.drive.clintonlangosch.com` with a clang-auth API key (R52–R54).

**Cross-origin setup (web → api)**

- The UI calls `https://api.drive.clintonlangosch.com/graphql` with `credentials: 'include'`.
- `ca_access` is a cookie on `.clintonlangosch.com`, and both hosts are on the same site, so the browser sends it.
- CORS allows only the app's origins (`https://drive.clintonlangosch.com`, plus `http://drive.localtest.me:3000` locally), with `Allow-Credentials: true`, and allows the `content-type` and `authorization` headers.
- The API checks `Origin` on cookie-authenticated mutations (N3).

### Data model (MongoDB)

All IDs are ObjectIds unless noted. One `items` collection holds both files and folders, so listing, search and trash work the same for both.

**users**: a directory of people who have signed in, refreshed just in time from token claims (at most once an hour per user).
```
_id: string (clang-auth sub)   email   name   roles: string[] (drive app roles)   lastSeenAt
```

**drives**
```
_id   kind: 'personal'|'shared'   name   ownerId (personal only)
members: [{ userId, role: 'manager'|'editor'|'viewer', addedAt, addedBy }]   (shared only)
pendingMembers: [{ email, role, addedBy, addedAt }]                         (resolved at first sign-in)
bytesUsed: number   createdBy   createdAt   deletedAt?   deletedBy?
index: { 'members.userId': 1 }, { ownerId: 1, kind: 1 } unique partial (personal), { 'pendingMembers.email': 1 }
```
A user's personal drive is created on their first request (R4).

**items**
```
_id   driveId   kind: 'file'|'folder'   name   parentId (null = drive root)
ancestors: [{ _id, name }]      root → parent, so the whole path is denormalized
pathText: string                 ancestor names joined, for search
uploaderId   uploaderName        "owner/uploader" for search and display (R40)
lastEditorId   createdAt   modifiedAt
-- files only --
mimeType   ext   category: image|pdf|document|spreadsheet|presentation|text|video|audio|archive|other
size   s3Key (immutable: drives/{driveId}/{itemId})   uploadStatus: 'uploading'|'ready'
upload?: { uploadId, partSize }                         (in-flight multipart only)
thumbKey?   textKey? (full extracted text in S3)
extractedText?: string (first 100 KB, searchable)       (R47/R48)
processing: { status: pending|running|done|failed|skipped, error?, attempts, updatedAt }
-- metadata (files and folders) --
description?: { value, source: 'user'|'ai' }            (R19, R50)
tags: [{ name, source: 'user'|'ai' }]
people: string[]   place?   date?: string (YYYY[-MM[-DD]])   (N9: matches childhood-archive catalog)
-- trash --
trashed: boolean   trashedAt?   trashedBy?   trashRootId?   (the item the user actually trashed)
```
Indexes:
- `{ driveId, parentId, trashed, kind, name }` for listings (R13/R14)
- `{ 'ancestors._id': 1 }` for subtree operations
- `{ driveId, trashed, modifiedAt: -1 }` for Recent
- `{ trashed, trashedAt }` for the janitor
- unique `{ driveId, parentId, name }` partial on `trashed: false`, so names are unique within a folder

**shares** (R28–R31)
```
_id   itemId   driveId   granteeUserId? | granteeEmail? (pending until first sign-in)
role: 'viewer'|'editor'   createdBy   createdAt
index: { granteeUserId: 1 }, { itemId: 1 }, { granteeEmail: 1 } partial
```

**links** (R32–R34)
```
_id   itemId   tokenHash (sha256 of a 32-byte random token)   expiresAt   createdBy   createdAt   revokedAt?
index: { tokenHash: 1 } unique
```

**counters**: AI monthly call count (N6), and per-IP rate-limit windows for public links. Entries expire through a TTL index.

### Access model (N1, R35)

There is a single pure function, `effectiveRole(user, item, ctx)`. It returns `owner | manager | editor | viewer | none`, and resolvers call it before doing anything.

1. **Drive role.** On a personal drive, `owner` if `drive.ownerId == user`. On a shared drive, the member's role.
2. **Share role.** The highest share role for `user` on `item._id` or any `item.ancestors[]._id`. Sharing a folder covers its descendants, including ones added later (R30), with no fan-out writes.
3. The effective role is the higher of the two, with ranking `owner = manager > editor > viewer > none`.

| Action | Minimum role |
|---|---|
| List, preview, download, zip | viewer |
| Create folder, upload, rename, move, edit metadata, trash, restore | editor |
| Share with users, create or revoke links (R28, R32) | owner / manager |
| Permanent delete, empty trash (R27) | owner / manager |
| Drive membership, rename, delete (R7–R9) | manager |
| Make any member a manager (R11) | app `admin` role |

App admins get **no implicit content access**. R11 only lets them change roles.

**Last-manager rule (R10):** membership mutations run as one conditional update that fails if the result would leave zero managers. That makes the rule race-safe without a transaction.

**Moves** stay within a single drive in v1. A share-editor who isn't a drive member can only move items within the subtree shared with them. A move rewrites `ancestors` and `pathText` on the moved item and its descendants with one `updateMany` over `ancestors._id`. A folder rename updates `ancestors.$[a].name` and `pathText` the same way.

**Listing what a user can reach** (Recent, search, Shared with me):
- `driveIds`: the user's personal drive plus the shared drives they're a member of. Small; read from `drives`.
- `sharedRootIds`: item IDs from `shares` where the grantee is the user. Small.
- The access filter is then `driveId ∈ driveIds OR _id ∈ sharedRootIds OR ancestors._id ∈ sharedRootIds`. It's cheap and needs no denormalized reader lists, so changing a share is a single write.

**Users directory (R3).** clang-auth has no API to list an app's users. The picker lists users from `users`, who have all signed in at least once with a `drive` grant. You can also enter an email: that creates a pending share, or a pending membership, which is turned into a real one on that person's first sign-in. *This partly meets R3; see Open questions.*

### API (GraphQL, `POST https://api.drive.clintonlangosch.com/graphql`)

The full schema lives in the SDL file in `api/`, with one resolver module per area. The web app generates its TypeScript types from it. These are the contracts:

```graphql
type Query {
  me: User!
  drives: [Drive!]!                              # personal + shared memberships (R38)
  drive(id: ID!): Drive
  folder(driveId: ID!, id: ID, sort: SortInput, after: String): FolderPage!   # id null = root (R13, R14)
  item(id: ID!): Item                            # details (R23)
  sharedWithMe(after: String): ItemPage!         # R31
  recent(byMe: Boolean, after: String): ItemPage!   # R36, R37
  trash(driveId: ID!, after: String): ItemPage!  # R24
  search(q: String!, filters: SearchFilters, after: String): SearchPage!   # R40–R45
  users(q: String): [User!]!                     # picker (R3)
  storage: StorageSummary!                       # R39
  downloadUrl(id: ID!, inline: Boolean): SignedUrl!       # R20, R22
  zipManifest(folderId: ID!, after: String): ZipManifestPage!   # R21
}

type Mutation {
  createSharedDrive(name: String!): Drive!                       # R5, R6
  renameDrive(id: ID!, name: String!): Drive!                    # R8
  deleteDrive(id: ID!): Boolean!                                 # R9
  restoreDrive(id: ID!): Drive!                                  # R9 (from Trash)
  setMember(driveId: ID!, user: PrincipalInput!, role: DriveRole): Drive!   # role null = remove (R7, R10, R11)
  createFolder(driveId: ID!, parentId: ID, name: String!): Item! # R12
  beginUpload(input: BeginUploadInput!): UploadTicket!           # R15–R17
  signParts(itemId: ID!, partNumbers: [Int!]!): [PartUrl!]!
  completeUpload(itemId: ID!, parts: [PartInput!]): Item!
  abortUpload(itemId: ID!): Boolean!
  renameItem(id: ID!, name: String!): Item!                      # R18
  moveItems(ids: [ID!]!, parentId: ID): [Item!]!                 # R18, R12
  updateMetadata(id: ID!, input: MetadataInput!): Item!          # R19, R50
  trashItems(ids: [ID!]!): Int!                                  # R24
  restoreItems(ids: [ID!]!): Int!                                # R25
  deleteForever(ids: [ID!]!): Int!                               # R27
  share(itemId: ID!, user: PrincipalInput!, role: ShareRole): [Share!]!   # role null = revoke (R28, R29)
  createLink(itemId: ID!, expiresAt: DateTime!): LinkCreated!    # returns the token once (R32)
  revokeLink(id: ID!): Boolean!                                  # R33
  retryProcessing(id: ID!): Item!                                # R51
}
```

- `PrincipalInput` is `{ userId }` or `{ email }`; an email creates a pending share or membership.
- Lists use cursor pagination of 100 items.
- Errors are GraphQL errors with `extensions.code` set to `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `BAD_USER_INPUT` or `RATE_LIMITED`. There are no stack traces in responses.
- **API-key tokens** (`amr` contains `api_key`) get `FORBIDDEN` on `trashItems`, `deleteForever`, `deleteDrive`, `setMember`, `share`, `createLink` and `revokeLink` (R54).

**Public REST (`/public/:token/…`, on the api Lambda):** `GET meta`, `GET list?folderId=`, `GET download/:itemId`, `GET zipManifest?folderId=`. Each one resolves the token hash, checks `expiresAt` and `revokedAt`, checks that the requested item is the linked item or inside it, and excludes trashed items. Download redirects to a presigned URL. The UI's `/s/:token` page on Netlify calls these.

### Uploads (R15–R17, N5)

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as api Lambda
  participant S as S3
  participant Q as SQS
  B->>A: beginUpload(parentId, name, size, mime, relativePath?)
  A->>A: access check, create missing folders (relativePath), resolve name conflict
  A->>A: insert item (uploadStatus=uploading)
  alt size <= 64 MB
    A-->>B: single presigned PUT
    B->>S: PUT object
  else larger
    A->>S: CreateMultipartUpload
    A-->>B: uploadId, partSize=16 MB
    loop batches of parts
      B->>A: signParts([n..m])
      B->>S: PUT part (4 parallel), keep ETag
    end
  end
  B->>A: completeUpload(itemId, parts)
  A->>S: CompleteMultipartUpload / HeadObject (verify size)
  A->>A: uploadStatus=ready, bytesUsed += size, processing=pending
  A->>Q: send { itemId }
  A-->>B: Item
```

- **Name conflicts:** an incoming name that already exists in the folder gets ` (1)`, ` (2)` and so on. Folder uploads merge into an existing folder with the same name.
- **Folder upload (R16):** the browser walks the dropped `DataTransferItem` entries or `webkitdirectory` files and sends a `relativePath`. The server creates folders idempotently, so parallel uploads into the same new folder don't race. The unique index plus upsert handles that.
- **Retry (R17):** a failed part is retried up to 3 times. A failed file can be retried by the user. `abortUpload` cleans up.
- **Safety nets:** an S3 lifecycle rule aborts incomplete multipart uploads after 1 day, and the janitor deletes items left in `uploading` for more than 24 h.
- **Bucket CORS** allows `PUT`/`GET` from the app origins and exposes `ETag`.
- **Presigned URLs and Lambda credentials:** presigned URLs are signed with the Lambda role's temporary credentials. They stop working when those credentials expire, which can be sooner than the URL's own TTL. A 15-minute TTL stays well inside that window. Each `signParts` batch is signed fresh, so long uploads aren't affected.

### Download and preview (R20, R22, N2)

- `downloadUrl` returns a presigned GET with a 15-minute TTL. It sets `ResponseContentDisposition` (attachment with the item's name, or inline for previews) and `ResponseContentType`.
- Previews use native elements: `<img>`, `<video>` and `<audio>` (S3 supports range requests), the browser's PDF viewer in an `<iframe>`, and `<pre>` or rendered markdown for text files up to 1 MB. Grids show thumbnails from `thumbKey` when they exist.
- HEIC files get a webp preview made by the processor if sharp's libheif build supports them on Lambda arm64. If not, HEIC files show a download.

### Zip downloads (R21): built in the browser

Lambda's synchronous responses (6 MB) and API Gateway's 30 s timeout rule out streaming a real zip from the API. Instead:

1. `zipManifest` returns pages of `{ id, path, size, url }` with presigned URLs (1 hour; a public link's end, if sooner), plus the folder's file count and bytes so the browser can check the cap first. Asking for a page again signs its links again, which is how an expired link is renewed.
2. The browser builds the zip as a stream (a small streaming-zip library) and fetches each file in turn.
3. On browsers with the File System Access API, it streams straight to disk. Elsewhere, it buffers in memory.

**Cap:** 5,000 files, plus 4 GB with streaming or 1 GB when buffering. Over the cap, the UI asks the user to download subfolders. Public links use the same flow through the public manifest.

### Processing pipeline (R47–R51, N6)

The `processor` Lambda handles one SQS message at a time and is idempotent. It skips any item whose `processing.status` is already `done` unless the message is a retry. Each file is streamed from S3 into `/tmp` (ephemeral storage set to 4 GB).

| Category | Text extraction (no AI) | AI step (Claude Haiku 5.5) |
|---|---|---|
| text / markdown / csv / json | Read the first 2 MB | Description + tags from the first 20k chars |
| pdf with a text layer | Extract the text layer | Description + tags from the first 20k chars |
| pdf that's scanned (< 100 chars per page on average) | — | OCR + description + tags. Send the PDF in chunks of ≤ 20 pages, ≤ 200 pages in total |
| docx / pptx / xlsx / odt | Office text extraction | Description + tags from the first 20k chars |
| image (incl. HEIC where supported) | Thumbnail with sharp (webp, 2 sizes) | OCR + description + tags (image resized to the model's long-edge limit) |
| video / audio / archive / other, or files > 2 GB | Skipped (`skipped`) | — |

Video thumbnails and transcripts are left for later. The Lambda limits wouldn't block them.

**Why Claude for OCR, not Textract:** one call returns OCR text, description, tags, and a guessed `people`, `place` and `date` as structured JSON. At Haiku 5.5's published $0.10 / $0.50 per MTok, a scanned page costs about $0.0005 (≈1.6k visual tokens + ≈2k page text + output). Textract's published text-detection rate is $0.0015 per page and returns only text, so we'd still need a second call for descriptions. This is the same pattern as photo-manager.

**Pricing note:** Haiku 5.5's price rises above 100k prompt tokens, so requests are chunked to stay under 100k. The system prompt and output schema are prompt-cached. The model ID lives in one config place.

**Results:**
- `extractedText` (truncated to 100 KB) goes on the item. The full text goes to S3 at `textKey`.
- `description` and `tags` are written **only where the user hasn't set them** (`source: 'user'` always wins, R50): a user's description is kept, and once the user has set any tags, AI adds none. `people`, `place` and `date` aren't filled by AI, since they carry no source marker to show a value is a guess (changed during task 29).
- `processing.status` ends as `done`, `failed` (with `error`) or `skipped`.

**Cost controls (N6):**
- `AI_ENRICHMENT=off` switches off AI steps, and text extraction still runs.
- Per-file caps: at most 200 pages and at most 10 Claude calls.
- A monthly call counter in `counters` stops AI steps after `AI_MONTHLY_CALL_LIMIT`.
- A Lambda reserved concurrency of 2 means a bulk upload drains slowly instead of fanning out.

**Retry (R51):** SQS redelivers up to 3 times for transient errors, then the message goes to the DLQ and the item is marked `failed`. `retryProcessing` resets the status and enqueues the item again.

### Search (R40–R46)

**Engine:** one Atlas Search index (`items_search`) on `items`. That's well within the Free tier's limit of 3 search indexes. Search ranks results by a weighted sum of matches across fields. A name match should beat everything else, and text that only appears inside the file should still rank, just lower.

**Index mapping (static):**

| Field | Types / analyzer | Purpose |
|---|---|---|
| `name` | `string` (custom analyzer: standard tokenizer, lowercase, ASCII folding, plus a word-delimiter filter so `IMG_2026_report-final` → `img 2026 report final`) and `autocomplete` (edgeGram 2–15, foldDiacritics) | Name match, prefix matching as you type |
| `tags.name`, `description.value`, `people`, `place` | `string`, `lucene.english` | Curated metadata |
| `uploaderName` | `string`, `lucene.standard` | "Author" (owner/uploader) |
| `pathText` | `string` (same analyzer as `name`) | Folder path |
| `extractedText` | `string`, `lucene.english` | Content |
| `driveId`, `_id`, `ancestors._id`, `uploaderId` | `objectId` / `token` | Access and owner filters |
| `category`, `kind`, `uploadStatus` | `token` | Filters |
| `trashed` | `boolean` | Filter |
| `modifiedAt` | `date` | Range filter and recency |

**Query: one `$search` `compound` stage**

- **filter** (doesn't affect score):
  - `trashed: false` and `uploadStatus` is not `uploading` (R45)
  - access: `compound.should[in(driveId, driveIds), in(_id, sharedRootIds), in(ancestors._id, sharedRootIds)]` with `minimumShouldMatch: 1` (R35, R45)
  - optional user filters: `category`, `uploaderId`, `driveId` or `ancestors._id` for a location, and a `modifiedAt` range (R44)
- **should** (scored), with `minimumShouldMatch: 1`:

| Clause | Field(s) | Boost | Why |
|---|---|---|---|
| `phrase`, slop 0 | name | 12 | The exact name typed |
| `autocomplete`, tokenOrder any, fuzzy maxEdits 1 / prefixLength 1 | name | 8 | Matches as you type, typo-tolerant (R42) |
| `text`, fuzzy maxEdits 1 / prefixLength 1 / maxExpansions 50 | name | 6 | Whole-word name match with typos |
| `text`, fuzzy | tags.name, description.value, people, place | 4 | Curated metadata ranks second (R41) |
| `text` | uploaderName | 3 | "mom's files" |
| `text` | pathText | 2 | Folder context ("taxes 2024") |
| `phrase`, slop 2 | extractedText | 2 | A phrase inside a document |
| `text`, fuzzy | extractedText | 1 | Content match ranks last (R41) |
| `near` modifiedAt, pivot 180 days | — | 1 | A small recency nudge as tie-breaker |

- **Why these boosts:** Lucene scores within each field are BM25. The boosts set the tier order from R41 so a name match almost always outranks a match only in content, while a document that matches the query in several fields still rises above one with a single weak name match.
- **Validation:** the weights are checked by a **relevance fixture** (see Testing) rather than tuned by feel.
- **Highlights:** the query returns `highlight` on `extractedText` and `description.value`, used for snippets (R43).
- **Paging:** results are sorted by score, and the next page uses `searchAfter`.
- **Mini-syntax:** the box also accepts `type:pdf`, `owner:<name>`, `in:"<drive>"`, `before:` and `after:`. These are turned into filters on the client and server; the rest of the input is the scored query. The filter chips in the UI write the same tokens.
- **Freshness (R46):** Atlas Search indexes new documents within seconds, so a file is searchable by name as soon as `completeUpload` finishes. Its content becomes searchable when the processor writes `extractedText`.
- **Tier:** start on the Free cluster (512 MB storage, 3 search indexes). The 100 KB cap on `extractedText` bounds document size; full text lives in S3. Move to Flex when storage passes about 400 MB. The admin storage view shows the Atlas data size.

### Trash (R24–R27, R9)

- **trashItems** sets `trashed`, `trashedAt`, `trashedBy` and `trashRootId = id` on each item, and on all its descendants (by `ancestors._id`) that aren't already trashed.
- The Trash view lists only items where `_id == trashRootId`.
- **restoreItems** clears these fields on items where `trashRootId == id`. If the original parent is now gone or trashed, it moves the item to the drive root (R25). A name conflict on restore gets ` (restored)`.
- **deleteForever and the janitor (R26, R27):** delete the S3 object, thumbnails and the text object, delete the item documents, then subtract from `bytesUsed`. This runs in batches of 500, in that order, so a crash leaves orphaned *documents* that the next run retries, never documents pointing at missing bytes. Bucket versioning keeps deleted objects as noncurrent versions for 7 days.
- **deleteDrive (R9):** sets `deletedAt`. The drive disappears from navigation and shows as a single "Drive: <name>" entry in its managers' Trash for 30 days. `restoreDrive` brings it back. After that, the janitor purges everything in it.

### Recent, Shared with me, storage (R31, R36–R39)

- **Recent:** a normal Mongo query: the access filter (as above), `kind: file`, `trashed: false`, sorted by `modifiedAt desc`, limit 50. "By me" adds `lastEditorId = me`. `modifiedAt` changes on upload, rename, move and metadata edits.
- **Shared with me:** the `shares` for the user, joined to items that aren't trashed, newest share first, showing who shared it.
- **Storage:** `drives.bytesUsed` is maintained by `$inc` on complete and purge. The janitor recomputes it weekly to fix drift. Admins also see the total across drives (R39).

### MCP server (R52–R54)

This follows the dev-standards agent-access pattern exactly: `mcp-server/` workspace, a `CLANG_AUTH_API_KEY` exchanged for a 15-minute token, and the `auth.ts` port from web-app-health-dashboard. It calls `api.drive.clintonlangosch.com` directly.

| Tool | GraphQL operation |
|---|---|
| `list_drives` | `drives` |
| `list_folder` | `folder` |
| `search_files` | `search` |
| `get_file` | `item` + extracted text. Reads `textKey` through a signed URL, paged in 20k-character chunks. |
| `recent_files` | `recent` |
| `get_download_url` | `downloadUrl` |
| `create_folder` | `createFolder` |
| `rename_item` | `renameItem` |
| `move_items` | `moveItems` |
| `update_metadata` | `updateMetadata` |
| `upload_files` | `beginUpload`, `signParts`, `completeUpload` (R55). Plan first, upload only with the confirmed plan's id. |

Nothing can delete, share or create links (R54). That's enforced by the API, not just left out of the tool list.

### Infrastructure (SAM, `infra/`)

**One stack, `clang-drive`, in us-west-2 (your default AWS region):**
- three Lambdas (arm64, Node LTS, bundled with esbuild)
- HTTP API with the custom domain `api.drive.clintonlangosch.com` (ACM certificate, DNS validated)
- the SQS queue and DLQ
- the EventBridge schedule
- the S3 bucket
- CloudWatch alarms and an SNS topic

**S3 bucket:**
- Block Public Access on, SSE-S3, versioning on
- lifecycle rules:
  - move file objects (`drives/` prefix) to **S3 Intelligent-Tiering** on day 0
  - abort incomplete multipart uploads after 1 day
  - expire noncurrent versions after 7 days
- **Why Intelligent-Tiering:** storage, not compute, is this app's main cost. Files nobody opens move automatically to cheaper tiers: Infrequent Access after 30 days, Archive Instant Access (about 68% cheaper) after 90. Access stays millisecond-level, with no retrieval fees. The per-object monitoring fee only applies to objects over 128 KB, so small derived objects (thumbnails, text) stay in Standard under the `derived/` prefix.
- CORS for the app's origins

**IAM:** each Lambda has its own role with least privilege.
- **api:** object read, write and delete plus the multipart actions on this bucket, and `sqs:SendMessage`.
- **processor:** object get and put on this bucket, plus the SQS consumer actions.
- **janitor:** object delete and list on this bucket.

**Secrets:** `MONGODB_URI` and `ANTHROPIC_API_KEY` live in SSM Parameter Store as SecureString values, and functions read them at cold start. The template has no account IDs; `samconfig.local.toml` is gitignored, as in clang-auth.

**Deploy:** a GitHub Actions workflow runs on push to `main` when `api/**` or `infra/**` change. It runs test and build, then `sam deploy`, using OIDC role assumption. It finishes with a smoke query against `/graphql` (`{ __typename }`) and `/health`. The web app deploys separately through Netlify's Git integration.

**Atlas region:** the cluster runs on AWS in `US_WEST_2` (Oregon), the same region as the Lambdas. Co-locating them is the biggest latency win for both cold and warm requests. Atlas doesn't publish which tiers each region offers, so check Free availability in Oregon when creating the cluster. If Free isn't offered there, use Flex in Oregon rather than splitting regions.

**Atlas networking:** Lambda has no static IP, and the Free and Flex tiers have no private networking, so Atlas network access allows `0.0.0.0/0`. The database user is strong and scoped to this database. See Risks.

### UI (frontend-design skill)

**Direction: "the family archive," editorial and warm, not generic SaaS.** This is an archive of keepsakes as much as a file manager, so the UI should feel like a well-kept card catalog: generous type and tinted paper neutrals, with color saved for meaning.

- **Type:** a characterful serif for display (drive names, folder titles, empty states), for example *Newsreader* or *Instrument Serif*. A clean humanist sans for the UI and data, for example *Public Sans* or *Hanken Grotesk*, not Inter or Roboto. Tabular numerals for sizes and dates. Fluid modular scale with `clamp()`.
- **Color (OKLCH):**
  - neutrals tinted toward warm paper, never pure white or black
  - one deep ink-blue accent for primary actions and focus
  - a persimmon signal color for destructive actions and upload errors
  - category hues kept muted, used only for file-type glyphs
  - light theme by default, dark theme through `light-dark()` with the same tinted ramp, not glow-on-black
- **Layout:**
  - a left rail with My Files, shared drives (listed by name with member avatars), Shared with me, Recent and Trash, plus storage usage at the bottom
  - a top bar dominated by the search field (`/` to focus, with filter chips that appear as you type)
  - a main pane with breadcrumbs, then a dense list view with a grid toggle; no wall of cards
  - **details and sharing open in a side panel, not a modal**, so the listing stays visible
- **Signature moments:**
  - Dragging files anywhere turns the current folder into a drop target, with the folder name set large in the display serif ("Drop into *Letters*").
  - A persistent upload tray at the bottom right shows per-file progress and retry.
  - Search results read like catalog entries: name, path in small caps, and a highlighted snippet in italic serif.
- **Empty states teach:** an empty drive explains drag-and-drop and folder upload. An empty Shared with me explains how sharing works.
- **Motion:** one staggered reveal when a listing loads (opacity and transform only, ease-out-quart), and progress and state changes. `prefers-reduced-motion` turns motion off.
- **Responsive (N8):** container queries for the list and grid. On phones the rail becomes a bottom bar with Home, Search, Drives and Shared, and the details panel becomes a full-height sheet. Upload, share and search stay available, not hidden.
- **Accessibility (N7):** everything works by keyboard (arrow keys in listings, Enter to open, `Del` to trash, `F2` to rename), roving focus, visible focus rings in ink-blue, AA contrast checked on the OKLCH ramp, live regions for upload progress, and a keyboard alternative to drag-and-drop for moves ("Move to…").

## Alternatives considered

- **All on Netlify Functions.** This was the first draft. It's the least infrastructure, but it has a 60 s synchronous limit, 15 min and 1 GB for background work, a 30 s scheduled limit, and long-lived AWS keys in env vars. It also has no stable API for future consumers. Rejected in favor of Lambda, by the user's choice.
- **An always-on server** (Lightsail container or EC2 t4g.nano, about $5–10/month; Fly.io or Render, about $2–7/month). It has no cold starts and a fixed IP for Atlas. Rejected: you pay for idle time, it's a single box to patch or monitor, long jobs compete with the API for CPU, and the off-AWS hosts bring back long-lived AWS keys. At family traffic, Lambda's compute is about $0.
- **ECS/Fargate (Express Mode)** is robust but costs about $25–40+/month, mostly for the load balancer. **AWS App Runner** has been closed to new customers since April 30, 2026.
- **Lambda function URL behind CloudFront, instead of API Gateway.** It's also about $0 and allows response streaming, but needs more configuration. HTTP API costs $1 per million requests and gives the simplest custom domain.
- **Hybrid: API on Netlify, processing on Lambda.** It keeps the API on the app's own origin, so no CORS. Rejected because it leaves two backends and still needs AWS keys on Netlify for presigning.
- **A separate `api-drive` repo.** This follows the dedicated-service default. Rejected because the data is private to this app and one PR should be able to change the schema, UI and MCP together. If a second consumer appears, the workspace can be split out.
- **REST instead of GraphQL.** GraphQL is the dev-standards default for a real data model. It suits the nested reads (item → shares → users) and gives the UI and MCP one typed surface.
- **Processing triggered by S3 events instead of SQS from the api.** S3 events fire before the api has verified the upload and set `ready`. An enqueue from `completeUpload` carries a verified `itemId` and gives retries and a DLQ for free.
- **Textract for OCR.** Rejected: it costs more per page and returns only text (see the pipeline section).
- **Denormalized reader lists on items for search access.** Rejected: sharing a big folder would mean rewriting every item under it.
- **Postgres full-text search.** Rejected during planning. Atlas Search offers fuzzy matching, autocomplete and per-field boosts on the default database.

## Risks

| Risk | Impact | Likelihood | Mitigation |
|---|---|---|---|
| The cookie or CORS between `drive.` and `api.drive.` misbehaves (SameSite, preflight, Safari cookie rules) | Sign-in appears broken | Medium | Proved in task 1 with a real deploy on both subdomains, tested in Chrome and Safari. Fallback: a Netlify proxy rewrite of `/api/*` to the API, which makes calls same-origin. |
| Native modules (sharp, PDF and Office extraction) don't bundle for Lambda arm64 | Processing breaks | Medium | Spike in the processing task. Build in CI on arm64 or with a Lambda layer, with a pure-JS fallback for PDF text |
| The Atlas Search access filter (`in` over arrays) behaves or performs differently than expected | Wrong or slow search; leaking items would be serious | Medium | Search task early. Fixture tests for denied cases run against Atlas Local (Docker), plus a 100k-item perf seed (N4) |
| Atlas reachable from `0.0.0.0/0` | Larger attack surface | Medium | Strong generated password, a database user scoped to this database, TLS only. Revisit private networking if the tier changes |
| Cold starts on the api Lambda make the first click slow | Sluggish feel | Medium | Atlas in the same region, one API function, 1 GB memory, small bundle, client reused across invocations. If it's still a problem: more memory, then provisioned concurrency, then an always-on server |
| OCR and AI cost runs away on a bulk upload | Unexpected bill | Low–Med | Per-file caps, monthly call limit, reserved concurrency, `AI_ENRICHMENT` switch (N6) |
| Large multipart uploads fail on flaky mobile connections | Bad UX on phones | Medium | Retry parts, lifecycle abort, janitor |
| Free Atlas storage (512 MB) fills | Writes fail | Medium over time | 100 KB text cap, storage visible to admins, planned move to Flex |
| Users not in the directory (no clang-auth listing API) | Can't pick someone who hasn't signed in | High | Pending shares and memberships by email |
| Accidental permanent loss of irreplaceable files | Severe | Low | S3 versioning (7-day noncurrent retention), purge only from trash after 30 days, Atlas metadata backed up with service-mongo-backups |

## Security considerations

- **Authentication:** clang-auth JWT from the `ca_access` cookie or `Authorization: Bearer`, verified in the api Lambda against JWKS (signature, issuer, expiry, `apps.drive`). The JWKS is cached across invocations. A malformed Bearer token is `401`, never a fallback to the cookie (R1, R2). The web `proxy.ts` only gates page loads; the API is the authority.
- **Authorization:** `effectiveRole` on every resolver, and table-driven tests for every role × action and share type (N1). App admins get no content access. API-key tokens are blocked from destructive, sharing and link mutations (R54).
- **CORS and CSRF:**
  - CORS allows the exact app origins with credentials, never `*`.
  - Cookie-authenticated mutations must come from an `Origin` on the allowlist.
  - Mutations are POST-only, with `content-type: application/json`, which forces a preflight.
  - Bearer requests skip the Origin check (N3).
- **S3:** private, encrypted and versioned. Only the Lambdas' roles can reach it, with no IAM users and no access keys. Presigned GET URLs last 15 minutes and each PUT URL covers one object (N2).
- **Public links:** 256-bit random tokens, stored only as sha256 hashes. An expiry is required, with a default of 7 days and a maximum of 1 year. Requests are rate-limited per IP (Mongo counters, plus API Gateway route throttling). Links can't reach outside their subtree or into trash (N3, R34).
- **Content safety:** previews use the stored content type with `nosniff`. HTML and SVG are always served as downloads (`attachment`), never inline. Files are served from the S3 domain, never from the app's origin.
- **Secrets:** SSM SecureString for Lambda, Netlify env for the web app (public config only: API URL and auth base URL), `.env.local` and a committed `.env.example` for development. GitHub Actions deploys through OIDC, with no stored AWS keys.
- **Privacy:** file content goes to the Anthropic API only for enrichment, and the switch turns that off. This is recorded in the README.

## Testing strategy

- **Unit (Vitest):**
  - `effectiveRole` and the action matrix (exhaustive table)
  - the last-manager rule
  - the name-conflict resolver
  - the search query builder (snapshot of the generated `$search` stage for each filter and mini-syntax combination)
  - the processing router (category → steps)
  - zip manifest paging
  - auth middleware for a missing, expired, wrong-app and wrong-role token, an API-key token on a blocked mutation, and a bad Origin, using a local signing key and an overridden JWKS URL
- **Integration:** the Fastify app, run in-process with `inject`, against **MongoDB Atlas Local** (Docker image with Atlas Search), a local S3 emulator and a stub SQS client. Covers upload → complete → enqueue → listing, move and rename updating descendants, trash, restore and purge ordering, shares and pending email shares, and public-link boundaries. The Lambda handlers are thin adapters, each with a single smoke test.
- **Search relevance fixture:** about 40 seeded items across two users and two drives, with about 20 queries and their expected top-3 results and must-not-appear items. It covers name vs. content tiers, typos, prefixes, owner and path matches, and access exclusions. It runs in CI against Atlas Local, so a change to the boosts must keep it green.
- **Processing:** a Claude stub returns canned JSON. One opt-in live test runs on a sample scan.
- **Deploy smoke:** after `sam deploy`, the workflow queries `/health` and `{ __typename }`.
- **Perf (N4):** a seed script generates 100k items. It measures p95 for `folder`, `recent` and `search` against the deployed stack, and is run by hand before release.
- **Manual checks:** each UI task, plus an accessibility pass (keyboard only, and a contrast check) and a phone check (N7, N8).

## Monitoring and observability

- Lambdas write structured JSON logs (operation, userId, duration, error code) to CloudWatch with 30-day retention.
- **CloudWatch alarms → SNS email to you:**
  - DLQ depth > 0
  - api 5xx rate > 5% over 10 minutes
  - janitor errors
  - processor throttles sustained for an hour
- **AWS Budgets** alert by email when month-to-date spend passes $10.
- Processing failures show per file in the UI. Admins can list `failed` items with a `processing.status` filter.
- The janitor logs counts on each run: purged, stale uploads, bytes reconciled.

## Rollout and rollback

- Walking-skeleton deploy first: the web app on Netlify at `drive.`, and the api stack at `api.drive.`.
- After that, the api deploys from `main` through GitHub Actions, and the web app's production deploys from `main` through Netlify (previews from `develop` and PRs).
- It's invite-only, so going live means running `clang-auth grant set` for each family member.
- **Web rollback:** in Netlify, publish the previous deploy.
- **API rollback:** re-run the deploy workflow on the previous commit. The api Lambda is published with a `live` alias, so pointing the alias at the previous version is the fast path.
- **Data:** schema changes are additive in v1. Back up Atlas with service-mongo-backups before any migration script. S3 versioning protects against deletes made by mistake.

## Open questions

1. **R3 user picker:** v1 lists users who have signed in, plus pending shares by email. Should we add a "list users with a grant for app X" endpoint to clang-auth later? (Cross-repo; not blocking.)
2. **Moving between drives:** v1 limits moves to one drive. Is moving from My Files to a shared drive needed in v1? (Recommend: later.)
3. **Environments:** prod plus local only. Netlify deploy previews on `*.netlify.app` can't receive the auth cookie anyway. Add a `dev` stack (`api.dev.drive.`) later if it's needed.
4. **Haiku 5.5 image tier:** confirm which image-resolution tier applies, to set the resize target. *(build-time check)*

## Build order

Riskiest first: the two-subdomain deploy and the cookie and CORS setup, then auth, then the search and access filter, then everything else.

1. **Walking skeleton:**
   - workspaces (`web/`, `api/`, `mcp-server/` stub, `infra/`), Next.js + Tailwind, Vitest, ESLint, CI on PRs
   - SAM stack with the api Lambda (Fastify + Mercurius `hello` query and `/health`), HTTP API with a custom domain, and the GitHub Actions OIDC deploy
   - web on Netlify at `drive.`, calling `api.drive.` with credentials, with CORS working
2. **clang-auth:** page redirect (`proxy.ts`), API verification, grant check and the "ask for access" page, the JIT `users` directory, and the Origin check. Confirm the cookie reaches `api.drive.` in Chrome and Safari (R1, R2, N3).
3. **Storage foundation:** S3 bucket (CORS, Intelligent-Tiering and other lifecycle rules, versioning, Block Public Access) and IAM in the stack, the Atlas cluster in AWS `US_WEST_2` (check the tier), SSM parameters, and the Mongo and S3 clients.
4. **Access core and drives:** `effectiveRole`, personal drive auto-creation, shared drive create, rename and membership (including pending), and the last-manager rule (R4–R11, N1).
5. **Folders and listing API:** `createFolder` and `folder` with sorting and pagination (R12–R14).
6. **UI shell and browsing:** design tokens, rail, top bar, breadcrumbs, list and grid, and drive management panels (R13, R14, R38, N7, N8).
7. **Uploads:** single and multipart, upload tray, retry (R15, R17, N5).
8. **Folder upload:** relativePath and drag-and-drop of folders (R16).
9. **Search:** Atlas Search index, query builder with the access filter, relevance fixture and search UI, metadata fields first (R40–R46).
10. **File operations and details panel:** rename, move, metadata editing (R18, R19, R23).
11. **Download and preview** (R20, R22, N2).
12. **Sharing with users:** pending email shares and Shared with me (R3, R28–R31, R35).
13. **Public links:** `/s/:token` page and public routes, rate limiting (R32–R34).
14. **Trash:** restore, deleteForever, drive deletion and restore, janitor Lambda and schedule (R9, R24–R27).
15. **Home:** Recent and storage usage (R36, R37, R39).
16. **Processing pipeline:** SQS, DLQ, processor Lambda, text extraction, thumbnails, status, retry, and the arm64 native-module spike (R47, R51).
17. **AI enrichment:** OCR, description, tags, cost controls (R48–R50, N6).
18. **Zip downloads** (R21).
19. **MCP server** (R52–R54).
20. **Hardening pass:** perf seed and N4 check, CloudWatch alarms and the AWS Budgets alert, accessibility and phone pass (N4, N7, N8).
21. **Close-out.**
