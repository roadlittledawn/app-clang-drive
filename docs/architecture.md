# Architecture

How Clang Drive is built. How to run it in production is in [operations.md](operations.md). How to work on it locally is in [development.md](development.md). The security model is in [security.md](security.md).

## Components

```mermaid
flowchart LR
  B[Browser<br/>Next.js on Netlify<br/>drive.clintonlangosch.com] -->|GraphQL, cookie| GW[API Gateway HTTP API<br/>api.drive.clintonlangosch.com]
  M[mcp-server<br/>local, stdio] -->|Bearer token| GW
  GW --> API[Lambda: clang-drive-api<br/>Fastify + Mercurius]
  B -->|presigned PUT / GET| S3[(S3 files bucket)]
  API --> DB[(MongoDB Atlas<br/>+ Atlas Search)]
  API -->|presign, multipart| S3
  API -->|itemId| Q[[SQS: clang-drive-processing<br/>+ DLQ]]
  Q --> P[Lambda: clang-drive-processor]
  P --> S3
  P --> DB
  P -->|text and images| C[Claude Haiku 5.5]
  EB[EventBridge Scheduler<br/>daily 11:00 UTC] --> J[Lambda: clang-drive-janitor]
  J --> S3
  J --> DB
  J --> Q
  API -.JWKS.-> A[clang-auth]
```

| Component | What it does | Where |
|---|---|---|
| **web** | The UI. It has no server-side data access: every read and write goes through the GraphQL API. `proxy.ts` only sends page loads without a valid `ca_access` cookie to clang-auth (or to `/no-access` when the token has no `drive` grant). `/s/<token>` (public links) needs no sign-in. | Netlify, `web/` |
| **api** | One Lambda for the whole API: GraphQL at `/graphql`, the public-link REST routes at `/public/*`, and `/health`. It holds every access check and presigns every S3 URL. 1 GB, 29 s timeout, published to a `live` alias. | `api/src`, `clang-drive-api` |
| **processor** | Reads text out of files, makes thumbnails and runs the AI step. One SQS message at a time, at most two at once. 3 GB, 15 minutes. | `api/src/processor`, `clang-drive-processor` |
| **janitor** | Daily clean-up: old trash, deleted drives, abandoned uploads, files that missed processing, and on Sundays each drive's `bytesUsed`. | `api/src/janitor`, `clang-drive-janitor` |
| **mcp-server** | A local MCP server that calls the API as you with a clang-auth API key. See [its README](../mcp-server/README.md). | `mcp-server/` |
| **infra** | The SAM template for the `clang-drive` stack (us-west-2), plus the one-time deploy roles. See [its README](../infra/README.md). | `infra/` |

All three Lambdas share one codebase (`api/`), bundled separately by `api/scripts/bundle.mjs`. Heavy modules (sharp, PDF and Office readers) are only in the processor's bundle, which keeps the api's cold start short.

**Cross-origin:** the web app calls `api.drive.` with `credentials: "include"`. The `ca_access` cookie is set by clang-auth on `.clintonlangosch.com`, and both hosts are the same site, so the browser sends it. CORS allows only `https://drive.clintonlangosch.com` (the `CorsOrigins` stack parameter), with credentials.

## Flows

### A request

1. The browser posts GraphQL to `/graphql` with the cookie. The MCP server sends `Authorization: Bearer` instead.
2. The auth hook (`api/src/auth`) verifies the clang-auth JWT against the cached JWKS: signature, issuer, expiry, and a grant for the `drive` app. A cookie-authenticated mutation must also come from an allowed `Origin`.
3. The first request of each user creates their personal drive and refreshes their row in `users` (at most hourly), which is what the people picker lists.
4. The resolver loads the item, its drive and the caller's shares, then asks `effectiveRole` and `can` (below) before doing anything.
5. Errors are GraphQL errors with `extensions.code`: `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `BAD_USER_INPUT` or `RATE_LIMITED`.

### An upload

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as api
  participant S as S3
  participant Q as SQS
  B->>A: beginUpload(parent, name, size, type, relativePath?)
  A->>A: access check, create missing folders, pick a free name
  A->>A: insert item (uploadStatus = uploading)
  alt up to 64 MB
    A-->>B: one presigned PUT
    B->>S: PUT
  else larger
    A->>S: CreateMultipartUpload
    A-->>B: 16 MB parts
    loop batches of parts
      B->>A: signParts
      B->>S: PUT parts, 4 at a time
    end
  end
  B->>A: completeUpload(parts)
  A->>S: complete, then HEAD to check the size
  A->>A: uploadStatus = ready, bytesUsed += size
  A->>Q: { itemId }
```

- Bytes never pass through Lambda. URLs last 15 minutes. Each `signParts` batch is signed fresh, so long uploads don't outlive their URLs.
- **Names:** a taken name gets " (1)", " (2)"…. A folder upload merges into an existing folder of the same name. Folders are created idempotently, so parallel uploads into one new folder don't race (the unique name index catches it).
- **Empty folders** dropped from the desktop are created with `createFolderPath`.
- **Abandoned uploads:** an upload holds its name while it's active. `uploadActiveAt` is touched by `beginUpload` and `signParts`. After an hour without signs of life, the next upload, rename, move or new folder that wants the name discards it. If it's still active, they get `CONFLICT` with reason `NAME_HELD_BY_UPLOAD`. The janitor removes uploads unfinished after 24 hours, and an S3 lifecycle rule aborts incomplete multipart uploads after a day.
- An upload only counts once S3 confirms it (N5).

### Downloads, previews and zips

- `downloadUrl` returns a 15-minute presigned GET with the file's name and type. HTML and SVG are always sent as attachments, never shown inline.
- Previews use the browser's own `<img>`, `<video>`, `<audio>` and PDF viewer, plus text and markdown up to 1 MB, and Word files up to 20 MB. Grids and lists show the processor's thumbnails.
- **Word files are drawn in the browser** (`web/src/lib/items/word.ts`): `docx-preview` for `.docx` and `@file-viewer/doc` for `.doc`, picked by the file's first bytes, not its name. They draw into a frame that can't run script or load anything ([security.md](security.md#files-and-links)). Nothing is converted or stored, so files set to "Don't read contents" preview too.
- **Zips are built in the browser** (`client-zip`). Lambda can't stream a large zip. `zipManifest` returns pages of `{ path, size, url }` with 1-hour links, and the browser fetches each file into the zip. With the File System Access API it streams to disk; elsewhere it buffers. The cap is 5,000 files, plus 4 GB streaming or 1 GB buffered. Public links use the same flow.

### A processing run

1. `completeUpload` (or **Try again**, or the janitor) sends `{ itemId }` to `clang-drive-processing`.
2. The processor skips the file if it's already done, if it's in a "Don't read contents" folder, or if its type isn't read. Video, audio, HEIC, archives and files over 2 GB are skipped.
3. It reads text from plain-text files, PDFs with a text layer, and Word, PowerPoint, Excel and OpenDocument files. Images get two webp thumbnails (`derived/thumbs/`).
4. The text is masked (below). The first 100 KB goes on the item as `extractedText`, for search. The full text goes to `derived/text/<id>.txt`.
5. **AI step**, when it's on and under its limits: images and scanned PDFs (under 100 characters a page) go to Claude for their text, 20 pages at a time, at most 200 pages. Every file with text gets a suggested description and tags. At most 10 calls a file, and `AiMonthlyCallLimit` a month (default 3,000, counted in `counters`).
6. AI descriptions and tags are saved with `source: AI` and only where nobody set them. A description you typed is kept, and once you've set any tags, AI adds none. People, place and date are never filled by AI.
7. `processing.status` ends `done`, `failed` (with a reason) or `skipped`, and `processing.ai` records `done`, `off`, `limit`, `failed` or `none`.

A transient error puts the message back. On the third delivery, or when the file can't be read, the file is marked failed and an editor can choose **Try again**, which also covers an AI step that failed on a finished file. Messages that keep failing land in the dead-letter queue.

## Data model

MongoDB database `clang-drive`. Each process creates the indexes on its first connection (`api/src/db/indexes.ts`).

| Collection | Holds | Notes |
|---|---|---|
| `users` | People who have signed in: clang-auth `sub` as `_id`, email, name, app roles, `lastSeenAt` | The people picker. clang-auth has no "list an app's users" API. |
| `drives` | `kind: personal` (one per user, `ownerId`) or `shared` (`members` with roles, `pendingMembers` by email), `bytesUsed`, `deletedAt` | Pending members become real on that person's first sign-in. |
| `items` | Files and folders together (shape below) | One collection, so listing, search and trash treat both the same. |
| `shares` | `itemId`, `granteeUserId` or a pending `granteeEmail`, `role: viewer \| editor` | A folder share covers everything under it, including later additions. |
| `links` | Public links: `itemId`, `tokenHash` (SHA-256), `expiresAt`, `revokedAt` | The token itself is never stored. |
| `counters` | The AI monthly call count (`ai-calls-YYYY-MM`) and per-IP rate-limit windows | Entries expire through a TTL index. |

An **item** carries:

- `driveId`, `parentId` (null at the drive root), and `ancestors` (root → parent, `{ _id, name }`), so the whole path is on the item. `pathText` holds the ancestor names joined, for search. A move or folder rename rewrites the descendants with one `updateMany` over `ancestors._id`.
- `uploaderId`, `uploaderName`, `lastEditorId`, `createdAt` and `modifiedAt`.
- Files only:
  - `mimeType`, `ext`, `category` and `size`
  - `s3Key = drives/<driveId>/<itemId>`, which never changes, so renames and moves don't touch S3
  - `uploadStatus`, plus `upload` and `uploadActiveAt` while uploading
  - processing results: `processing`, `extractedText`, `textKey` and `thumbs`
- Metadata, matching childhood-archive's catalog (N9): `description` and `tags`, each with a `source` of `USER` or `AI`, plus `people`, `place` and `date` (`YYYY`, `YYYY-MM` or `YYYY-MM-DD`).
- Privacy: `skipContents`, set on the item itself, and `contentsPrivate`, set when it or any folder above it has `skipContents`. `contentsPrivate` is kept in step by `syncPrivacy` after a change, a move or a restore.
- Trash: `trashed`, `trashedAt` and `trashedBy` on everything trashed. `trashRootId` points at the item the user picked, and `trashRoot` is set on that item only, which is what the Trash view lists.

Names are unique within a folder among items that aren't trashed (a partial unique index), compared without case.

**S3 layout** (`clang-drive-files-<account>`): `drives/…` holds file bytes, with Intelligent-Tiering from day 0. `derived/thumbs/…` and `derived/text/…` hold processor output and stay in Standard. The bucket is versioned, keeps old versions 7 days, and is kept if the stack is deleted.

## Access model

Every resolver goes through two pure functions in `api/src/access/roles.ts`, with table-driven tests for every role and action (N1):

- `effectiveRole` is the higher of two roles. The drive role is `owner` of your personal drive, or your membership role on a shared drive. The share role is the best share you have on the item or any folder above it.
- `can(role, action)` checks a minimum role:

| Action | Minimum role |
|---|---|
| List, preview, download, zip | viewer |
| New folder, upload, rename, move, edit details, trash, restore, "Don't read contents" | editor |
| Share, make or revoke public links, delete forever, empty trash | manager or owner |
| Members, rename or delete a shared drive | manager of that shared drive |

- **App admins** (the `admin` role in clang-auth's `drive` grant) get no content access. They can only make an existing member of a shared drive a manager.
- **The last manager** can't leave or be demoted: membership changes are one conditional update that fails if no manager would be left.
- **Moves** stay within one drive. Someone with only a share can move items only inside what was shared with them.
- **API keys** (tokens with `amr: ["api_key"]`) are refused, whatever the role: trash, delete forever, delete a drive, change members, share, make or revoke links, and turning "Don't read contents" off.
- **What you can reach** is the drives you belong to, plus the items shared with you and everything under them. Recent, Shared with me and search filter on `driveId ∈ your drives OR _id ∈ shared roots OR ancestors._id ∈ shared roots`, so changing a share is one write.
- **Public links** reach only their item and what's inside it. Trashed items are never reachable, and requests are rate-limited per IP. A link lasts at most a year.

## Search

One Atlas Search index, `items_search`. Its definition is in `api/src/search/index-definition.ts`, and the query builder is in `api/src/search/query.ts`.

- **Analyzers:** names and folder paths are split on case, digits and punctuation, so `IMG_2026_report-final` finds `report`. They also have an autocomplete form (edge n-grams, 2–15 characters). Descriptions, tags, people, place and file text use English stemming.
- **Filters** don't change scores:
  - not trashed and not still uploading
  - the access filter (above)
  - the user's own filters: type, kind, owner, drive, folder and date range
- **Scoring:** a result must match at least one of these clauses, and their boosts set the order:

| Clause | Field | Boost |
|---|---|---|
| exact phrase | name | 12 |
| autocomplete, one typo allowed | name | 8 |
| words, one typo allowed | name | 6 |
| words, one typo allowed | tags, description, people, place | 4 |
| words | uploader name | 3 |
| words | folder path | 2 |
| phrase (slop 2) | file text | 2 |
| words, one typo allowed | file text | 1 |

  Each field's own score is BM25. With these boosts, a name match almost always beats a match only in the text, while a file that matches in several fields still rises above one weak name match. A `near` clause on `modifiedAt` (180-day pivot) adds a small recency nudge.
- **The box's mini-syntax**: `type:`, `owner:`, `in:"<drive>"`, `after:` and `before:` turn into filters (`api/src/search/syntax.ts`). The filter chips write the same tokens. With no words left, results come back newest first.
- **Highlights** come from the file text and the description, for the snippets. Paging uses `searchAfter`.
- **Freshness:** a new file is searchable by name within seconds of `completeUpload`, and by its text once the processor has run.
- **Guard rails:** the relevance fixture (`relevance.fixture.ts`: about 40 items, about 20 queries with expected top results and items that must not appear, including access exclusions) runs in CI against Atlas Local. A change to the boosts also changes the query builder's snapshot.

## Privacy and masking

- **"Don't read contents"** (R56): editors can set it on a file or folder. Turning it on deletes the stored text and the AI descriptions and tags from that item and everything inside. Nothing more is read or sent to AI, and files moved in later inherit it. Turning it off queues the files to be read again, unless a folder above still has it. An upload can set it on the file from the start (`skipContents` on `beginUpload`), which the web app's "unread" upload choices and the MCP server's `dont_read_contents` do.
- **Masking** (`api/src/processor/redact.ts`) runs on all text before it's stored or sent to Claude, and on Claude's answers before they're stored. It replaces each match's letters and digits with `•`, keeping the last four so you can still tell which card or account it was (`•••-••-6789`). Passwords and keys become `[hidden]`. First come our own patterns: SSNs, card numbers that pass the Luhn check, and labelled accounts, IDs, Medicare numbers and passwords. Then the pinned openredaction library runs, limited to `LIBRARY_TYPES`. Its limits and the reasons are in [decisions-to-revisit.md](decisions-to-revisit.md#masking-only-sees-text-and-runs-two-passes).
- What reaches Anthropic is listed in [security.md](security.md#what-goes-to-anthropic).

## Why it's built this way

Choices made during planning, with what was turned down. The requirements' [Decisions](requirements.md#decisions) table has the product-level ones.

- **The API is a Lambda in this repo, not on Netlify, and not in its own repo.**
  - Netlify Functions have short time limits (60 s synchronous, 15 minutes background) and would need long-lived AWS keys for presigning.
  - Lambda uses IAM roles, has room for processing, and gives later consumers (import scripts, other apps) a stable API.
  - It stays in this repo because the data is private to this app, and one PR should be able to change the schema, the UI and the MCP server together. Split it out if a second consumer appears.
- **One API function, not one per route.** Fewer cold starts and one bundle. It's tuned for cold starts: Atlas in the same region, 1 GB, a small bundle, and clients reused between invocations. If cold starts become a problem, the next steps are more memory, then provisioned concurrency.
- **API Gateway HTTP API**, not a function URL behind CloudFront. It's the simplest custom domain, at $1 per million requests. Function URLs would allow response streaming, which isn't needed: zips are built in the browser.
- **Not an always-on server or Fargate.** They mean paying for idle time, a box to patch, and $5–40 a month. At family traffic, Lambda's compute costs about nothing.
- **Processing is queued by the API after `completeUpload`, not triggered by S3 events.** S3 events fire before the API has checked the upload. The queue carries a verified item id and comes with retries and a dead-letter queue.
- **Claude for OCR, not Textract.** One Claude call returns the text, a description and tags. Textract costs more per page and returns only text, so it would still need a second call.
- **Word files are drawn in the browser, not converted to PDF at upload.** Converting with LibreOffice would look closer to Word, but needs a container Lambda, stored PDFs and a backfill, and the server would have to open files set to "Don't read contents".
- **Search is Atlas Search, not Postgres full-text** or a separate engine. It gives fuzzy matching, autocomplete and per-field boosts on the database we already have, and one index fits the Free tier.
- **Search ranking uses fixed boosts checked by a fixture**, not tuning by feel or ML. The boosts encode R41's order (name, then details, then file text). The relevance fixture keeps a change from quietly breaking it.
- **Access is checked at query time**, not stored as reader lists on each item. Sharing a big folder would otherwise rewrite every item under it.
- **GraphQL**, not REST. It fits the nested reads (item → shares → people), and the UI and the MCP server share one typed surface. Public links use plain REST routes, since they're a few unauthenticated GETs.
- **S3 Intelligent-Tiering for file bytes.** Storage is the main cost, and files nobody opens move to cheaper tiers on their own, with no retrieval fees.
