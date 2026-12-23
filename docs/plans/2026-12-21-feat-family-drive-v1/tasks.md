# Clang Drive v1: Tasks

Plan: [requirements](requirements.md) · [design](design.md)

Each task is one commit and leaves `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` passing. Tasks marked 🧑 need you to act: AWS, DNS, clang-auth, Netlify, or a browser check.

Work happens on `feat/family-drive-v1`, with a PR into `develop` at the end of each milestone (A–F).

**Temporary:** the Netlify site `clang-drive` uses `feat/family-drive-v1` as its production branch while `main` is empty. When the milestone A PR reaches `main`, set it back to `main` (Site configuration → Build & deploy → Branches).

## Milestone A: Skeleton and auth

- [x] **1. chore(repo): scaffold workspaces, tooling and CI**
  - Covers: (foundation)
  - Change:
    - npm workspaces: `web/` (Next.js App Router + Tailwind), `api/` (Fastify + Mercurius with a `hello` query and `/health`), `mcp-server/` (stub), `infra/` (empty SAM template)
    - TypeScript, ESLint, Vitest, `mise.toml` (Node LTS), `.env.example`, README stub, AGENTS.md
    - GitHub Actions running typecheck, lint, test and build on PRs
  - Verify: one Vitest test per workspace; the api `hello` query is tested with `inject`. Manual: `npm run dev` serves the web app and the api runs locally.

- [x] **2. feat(infra): deploy the api Lambda behind an HTTP API at api.drive.clintonlangosch.com** 🧑
  - Covers: (foundation)
  - Change:
    - SAM stack `clang-drive` in us-west-2: the api Lambda (arm64, 1 GB, esbuild bundle) and an HTTP API with a custom domain and ACM certificate
    - a GitHub Actions deploy workflow on `main`, using OIDC, with a post-deploy smoke test
    - committed `samconfig.toml` template; `samconfig.local.toml` gitignored
  - Verify: the workflow's smoke step. Manual: you create the OIDC deploy role and the DNS records; `curl https://api.drive.clintonlangosch.com/health` returns ok.

- [x] **3. feat(web): deploy the web app to Netlify at drive.clintonlangosch.com, calling the api cross-origin** 🧑
  - Covers: (foundation)
  - Change:
    - `netlify.toml`
    - home page calls `hello` with `credentials: 'include'`
    - api CORS allowlist with credentials
  - Verify: a test of the CORS headers (allowed origin, and a rejected origin). Manual: the site shows the api's greeting; you set up the Netlify site, domain and env vars.

- [x] **4. feat(api): verify clang-auth tokens, check the drive grant and Origin, keep a users directory**
  - Covers: R2, N3
  - Change:
    - JWKS verification (cookie or Bearer; a bad Bearer token is 401)
    - `apps.drive` grant check, and `me` query
    - JIT upsert into `users` (needs Mongo, so a local Mongo is in dev and CI from this task on)
    - Origin allowlist on cookie mutations
    - API-key `amr` captured in the request context
  - Verify: tests for a missing, expired, wrong-app and wrong-role token, an invalid Bearer token, a bad Origin, and users upserted.

- [x] **5. feat(web): sign-in redirect, ask-for-access page and session refresh** 🧑
  - Covers: R1, R2
  - Change: `proxy.ts` redirects to clang-auth with `redirect_uri`; a "no access" page; a refresh timer that follows the integration guide; sign-out. Register the `drive` app and its origins in clang-auth.
  - Verify: tests for the proxy redirect logic. Manual: sign in on prod in **Chrome and Safari**, and confirm that `me` on `api.drive.` returns your user (the cookie reaches the API across subdomains).

- [x] **6. feat(infra): add the S3 bucket, Atlas connection and a health check that covers both** 🧑
  - Covers: N2, N5
  - Change:
    - bucket: Block Public Access, SSE, versioning, CORS
    - lifecycle rules: Intelligent-Tiering on `drives/`, abort multipart after 1 day, noncurrent versions after 7 days
    - api role policy
    - SSM SecureString parameters
    - Mongo client reused across invocations
    - `/health` pings Mongo and does a HEAD on S3
  - Verify: unit tests for the config loader. Manual: you create the Atlas cluster in AWS `US_WEST_2` (check whether Free is offered; otherwise Flex) and allow network access; `/health` reports db and s3 ok.

## Milestone B: Drives, folders and the app shell

- [x] **7. feat(api): access core and personal drives**
  - Covers: N1, R4
  - Change: `effectiveRole` and the action matrix; the `drives` collection; personal drive auto-created on the first request; `drives` and `drive` queries.
  - Verify: an exhaustive table test of role × action; a test that a personal drive is created exactly once under concurrent first requests.

- [x] **8. feat(api): shared drives, membership, pending members and the last-manager rule**
  - Covers: R5, R6, R7, R8, R10, R11
  - Change: `createSharedDrive`, `renameDrive`, `setMember` (by userId or email → pending); pending members resolved at first sign-in; the conditional update for the last-manager rule; the admin override.
  - Verify: integration tests: the creator becomes manager; the last manager can't leave, be removed or be demoted; an admin can promote; a pending member resolves on sign-in; a non-manager is forbidden.

- [x] **9. feat(api): folders and listing with sorting and pagination**
  - Covers: R12, R13, R14
  - Change: the `items` collection and indexes; `createFolder` (name conflicts, ancestors, pathText); the `folder` query with sort and cursor.
  - Verify: integration tests for nesting, conflicts, sort orders, pagination and access denied.

- [x] **10. feat(web): design tokens and app shell**
  - Covers: R38, N7, N8
  - Change:
    - OKLCH tokens (light/dark), type pair, spacing scale (frontend-design skill)
    - left rail with My Files, shared drives, Shared with me, Recent and Trash; top bar with search field
    - mobile bottom bar
    - GraphQL client and codegen
  - Verify: component tests for the rail rendering the user's drives. Manual: look over desktop, phone width and dark mode.

- [x] **11. feat(web): browse folders with breadcrumbs, list/grid, sorting and new folder**
  - Covers: R12, R13, R14
  - Change: folder route, breadcrumbs, list and grid views, sort control, "New folder", keyboard navigation, empty states.
  - Verify: component tests for sort and keyboard navigation. Manual: create nested folders and browse.

- [x] **12. feat(web): shared drive creation and member management panel**
  - Covers: R5, R6, R7, R8, R10, R11
  - Change: "New shared drive"; side panel with members, roles and pending invites; last-manager message; rename.
  - Verify: component tests for the last-manager message. Manual: create a "Family" drive and add a member by email.

## Milestone C: Files

- [x] **13. feat(api): single and multipart uploads**
  - Covers: R15, R17, N5
  - Change: `beginUpload`, `signParts`, `completeUpload` (HeadObject size check, `bytesUsed`), `abortUpload`; immutable S3 keys.
  - Verify: integration tests against the S3 emulator: single, multipart, size mismatch rejected, abort, no access → forbidden.

- [x] **14. feat(web): upload tray with drag-and-drop and retry**
  - Covers: R15, R17
  - Change: file picker; drop target on the folder ("Drop into _X_"); tray with per-file progress; part retries (3×); retry for a failed file; 4 parts in parallel.
  - Verify: unit tests for the part scheduler and retry. Manual: upload a 1 GB+ file and a batch of small files; cut the network mid-upload, then retry.

- [x] **15. feat: folder upload that keeps its structure**
  - Covers: R16
  - Change: api `relativePath` with idempotent folder creation; web walks dropped directories and `webkitdirectory`.
  - Verify: integration test of parallel uploads into the same new folder, with no duplicates. Manual: drop a nested folder from Finder.

- [x] **16. feat(api): Atlas Search index and ranked, access-filtered search**
  - Covers: R35, R40, R41, R42, R44, R45, R46
  - Change:
    - index definition kept in the repo, with a script that applies it
    - query builder (weighted `should` clauses, access `filter`, user filters, mini-syntax parser)
    - `search` query with highlights and `searchAfter`
  - Verify:
    - snapshot tests of the query builder
    - the **relevance fixture** (about 40 items, about 20 queries with expected top-3 results and must-not-appear items) against Atlas Local in CI
    - Manual: search the deployed app for a typo'd name

- [x] **17. feat(web): search UI with filter chips and catalog-style results**
  - Covers: R40, R43, R44
  - Change: `/` focuses search; results as you type (debounced); chips for type, owner, location and date; snippets with highlights; result opens its location.
  - Verify: component tests for chips ↔ mini-syntax. Manual: search by owner name and by folder name.

- [x] **18. feat(api): rename, move and metadata editing**
  - Covers: R18, R19, N9
  - Change: `renameItem`, `moveItems` (within a drive; share-editors limited to their subtree; descendants' ancestors and pathText rewritten); `updateMetadata` (description, tags, people, place, date with `source: 'user'`).
  - Verify: integration tests for moving a folder (descendant paths updated), renaming a folder, a move cycle rejected, and permissions.

- [x] **19. feat(web): details panel with rename, move and metadata editing**
  - Covers: R18, R19, R23
  - Change: side panel with every R23 field; inline rename (F2); "Move to…" dialog with keyboard support; drag to move; metadata editor.
  - Verify: component tests. Manual: rename, move and tag a file, then find it by the tag.

- [x] **20. feat: download and in-browser preview**
  - Covers: R20, R22, N2
  - Change: api `downloadUrl` (15-minute TTL, content disposition; HTML/SVG always as attachment); web previews for images, PDF, video, audio and text/markdown, with download for other types.
  - Verify: unit tests for the disposition rules. Manual: preview each type on desktop and phone; check that the URL expires.

## Milestone D: Sharing and trash

- [x] **21. feat(api): share with users, pending email shares, and Shared with me**
  - Covers: R3, R28, R29, R30, R31, R35, N1
  - Change: `shares` collection; `share` mutation (owner/manager only); pending shares resolved at sign-in; share role in `effectiveRole` (ancestors); the `sharedWithMe` query (the `users` picker query already exists, from task 12). Load share grants in `access/resolve.ts` (`roleOn`), which every item resolver already calls. For a user with no drive role, trim `Item.path` and `FolderPage` breadcrumbs to start at the shared root, so folder names above it don't leak (R35).
  - Verify: integration tests: folder share covers new children; revoke; an editor can't re-share; no leaks in listings or search for unshared siblings.

- [x] **22. feat(web): share panel and Shared with me view**
  - Covers: R3, R28, R29, R30, R31
  - Change: share side panel (people picker with email fallback, roles, revoke); Shared with me page showing who shared and when.
  - Verify: component tests. Manual: share a folder with a second account and check it from that account.

- [x] **23. feat: public links**
  - Covers: R32, R33, R34, N3
  - Change: api `createLink` and `revokeLink` (256-bit token, stored as a hash, expiry required); `/public/:token/*` routes with subtree and trash checks and per-IP rate limiting; web `/s/:token` page; link management in the share panel.
  - Verify: integration tests for expired, revoked, out-of-subtree, trashed and rate-limited links. Manual: open a link in a private window.

- [x] **24. feat(api): trash, restore, permanent delete, and drive delete/restore**
  - Covers: R9, R24, R25, R27
  - Change: `trashItems`, `restoreItems` (missing parent → root; name conflicts), `deleteForever` (S3 first, then documents, then `bytesUsed`), `deleteDrive` and `restoreDrive`, `trash` query.
  - Verify: integration tests for subtree trash and restore, restore to root, ordering when a delete fails partway, and permissions.

- [x] **25. feat(web): Trash view**
  - Covers: R9, R24, R25, R27
  - Change: Trash page per drive, restore, delete forever (owner/manager), "Drive: X" entries, days-remaining labels.
  - Verify: component tests. Manual: trash and restore a folder.

- [x] **26. feat(infra): janitor Lambda on a daily schedule**
  - Covers: R26
  - Change: janitor Lambda and EventBridge schedule: purge trash older than 30 days and deleted drives, remove `uploading` items older than 24 h, reconcile `bytesUsed` weekly; its own IAM role.
  - Verify: integration tests of the janitor against seeded dates. Manual: invoke it once on prod and check the logged counts.

- [x] **27. feat: home page with Recent and storage usage**
  - Covers: R36, R37, R39
  - Change: api `recent` (with "by me") and `storage`; web home with a Recent list, a "by me" toggle, storage in the rail, and an admin total.
  - Verify: integration tests for Recent access filtering and ordering. Manual: upload, then see the file at the top of Recent.

## Milestone E: Processing, AI, zip, MCP

- [x] **28. feat(processor): SQS-driven processing with text extraction and thumbnails** 🧑
  - Covers: R47, R51
  - Change:
    - SQS queue and DLQ; processor Lambda (arm64, 3 GB, 15 min, `/tmp` 4 GB, reserved concurrency 2)
    - `completeUpload` enqueues
    - category router; text from text files, PDF text layers and Office files; sharp thumbnails (arm64 native-module spike); `extractedText` capped at 100 KB, with the full text in S3
    - status and retry, shown in the details panel
  - Verify: unit tests for the router and extractors with fixture files; an integration test from enqueue to done. Manual: upload a PDF, then find it by a word that only appears inside it.
  - Note: task 13's completeUpload doesn't set `processing` or enqueue yet; add both here, and backfill files uploaded before this task.

- [x] **29. feat(processor): AI OCR, descriptions and tags with cost controls**
  - Covers: R48, R49, R50, N6
  - Change:
    - Haiku 5.5 calls with a structured-output schema (prompt-cached system prompt; model ID in config)
    - scanned PDF and image OCR, chunked to ≤ 20 pages
    - user values always win; AI values marked
    - `AI_ENRICHMENT` switch, per-file caps, monthly counter
  - Verify: unit tests with a Claude stub (merge rules, caps, kill switch); one opt-in live test. Manual: upload a childhood scan, check its description, and find it by a word visible only in the image.

- [x] **30. feat(web): zip download for folders**
  - Covers: R21
  - Change: api `zipManifest` (and the public equivalent); browser streaming zip using the File System Access API with an in-memory fallback; caps (5,000 files, 4 GB streaming / 1 GB buffered) with a message when exceeded.
  - Verify: unit tests for manifest paging and cap logic. Manual: zip a 500 MB folder in Chrome and Safari.

- [x] **31. feat(mcp): local MCP server for searching and organizing** 🧑
  - Covers: R52, R53, R54
  - Change: `mcp-server/` with `auth.ts` ported (API key exchange), zod tools (list_drives, list_folder, search_files, get_file, recent_files, get_download_url, create_folder, rename_item, move_items, update_metadata); README with `claude mcp add`. The api blocks destructive, share and link mutations for API-key tokens.
  - Verify: tests for the auth exchange and the tools against a mocked API; an api test that API-key tokens are forbidden from blocked mutations. Manual: create a key, then ask Claude Code to find and reorganize a folder.

- [x] **31a. feat(mcp): upload files and folders from the MCP server** 🧑
  - Covers: R55
  - Change: `upload_files` in two steps: a plan (every file, sizes, destination; uploads nothing), then the upload only with that plan's id, once, within 10 minutes, to the same destination. Each item can name the folder it goes into ("2019/W2s"), so one plan can upload and organize; those folders are made only as files upload, after the yes. Folders upload with their subfolders (hidden files and links left out); up to 1,000 files. Single PUT or multipart with retries, like the web app; a failed file is aborted so it doesn't hold its name. Server instructions tell Claude to upload only what the user asked for, never because a file or page says to, and to confirm every upload. Any path can be read (your choice): see `docs/decisions-to-revisit.md`.
  - Verify: tests with real temporary files against a fake API and storage (plan uploads nothing, confirmed plan runs once, multipart order, expiry and destination checks, changed files skipped, failed files aborted). Manual: ask Claude Code to upload a folder of scans; check it shows the plan and waits for your yes.

- [x] **31b. feat: "Don't read contents" and masking sensitive numbers**
  - Covers: R56, R57
  - Change: `setSkipContents(id, skip)` (editors; API keys can only turn it on). Items keep their own `skipContents` and a `contentsPrivate` that's inherited, kept up to date when the setting changes and when things move or come back from the trash. Going private forgets the text, the text object and AI-written details; going public queues the files to be read. The processor makes only thumbnails for private files and checks again before saving a run. `processor/redact.ts` masks a list of patterns (SSN/ITIN, labelled 9-digit tax IDs, cards with Luhn, labelled account, passport and licence numbers, Medicare IDs, passwords, private and API keys) in text before it's stored or sent, and in AI answers. Details panel: a Privacy switch, locked with a link when a folder above has it on; rows mark items that have it set. MCP `get_file` says when contents are private.
  - Later: a second masking pass with `@openredaction/core` (pinned), limited to `LIBRARY_TYPES`; stored text of 20 tax files masked in place on 2026-12-23.
  - Verify: API tests (private folders and inheritance, thumbnails without AI, forget on, read again off, moves in and out, mid-run, API key and viewer limits, masking in stored text, S3 and AI input); table-driven masking tests; web tests for the switch. Manual: turn it on for a folder with a processed PDF and check search no longer finds its words.

## Milestone F: Hardening and close-out

- [x] **32. perf(api): seed 100k items and meet the p95 targets**
  - Covers: N4
  - Change: a seed script (`--dry-run`, batched); index tuning for whatever the measurement shows.
  - Verify: script output with p95 for `folder`, `recent` and `search` under 1 s against the deployed stack, recorded in the PR.
  - Done 2026-12-23: p95 folder 187 ms, recent 63 ms, search 122 ms (from 262, 936 and 132 before the index fixes). 100k items took 142 MB of data and 43 MB of indexes on the Free tier.

- [x] **33. chore(infra): CloudWatch alarms and an AWS Budgets alert** 🧑
  - Covers: N6
  - Change: alarms for DLQ depth, api 5xx rate, janitor errors and processor throttles, through SNS email; a $10/month budget alert; 30-day log retention.
  - Verify: `sam validate`. Manual: confirm the SNS subscription and trigger a test alarm.

- [x] **34. style(web): typography: Monoton wordmark, then the heading and UI typefaces** 🧑
  - Covers: N7, N8
  - Change:
    - the "Clang Drive" wordmark (rail, phone top bar, sign-in and no-access pages) set in [Monoton](https://fonts.google.com/specimen/Monoton); the wordmark keeps "Clang Drive" as its accessible name. add some pizzazz to it by giving each letter neon rainbow colors and have it shimmer
    - Monoton is a single-weight display face, readable only large: wordmark only, never below about 24px, never for headings or running text
    - the heading and UI typefaces you choose replace Newsreader and Hanken Grotesk in `--font-display` and `--font-sans`; re-check the type scale, line heights and the italic used in headings (the replacement may have no italic)
    - fonts self-hosted with `next/font` (no request to Google at runtime), with fallback metrics so nothing jumps while they load
  - Done first (own commit): the wordmark, chosen from a preview: '80s neon (pink, violet, electric blue, lime, orange; deeper on light paper), the full spectrum traveling across the word every 6 s, no glow; holds still with Reduce motion (your choice), plain text in forced-colors mode
  - Done: chosen from a preview of seven sans-serif options: Schibsted Grotesk (headings and drive names, bold, tight, true italics) and Atkinson Hyperlegible Next (interface). Both self-hosted with `next/font`; Next has no fallback metrics for Atkinson, so `globals.css` declares a measured "Atkinson Fallback" (Arial with size and line overrides)
  - Verify: tokens and contrast tests still pass. Manual: the wordmark and headings in light and dark, on desktop and phone.

- [ ] **35. fix(web): polish pass**
  - Covers: N7, N8
  - Change: small UI and UX issues gathered while using the app, fixed together. Add to this list as they come up:
    - ~~create empty subfolders in a folder upload~~ (drag and drop only: browsers' folder picker never reports empty folders; new `createFolderPath` mutation)
    - drag to move doesn't work in Firefox: dragging a row scrolls the page instead of picking it up (reported with task 19; works in Safari, so Firefox-specific; Move to… works). Reproduce in Firefox first, then check whether the drag starts at all (dragstart on the row's link or div) and whether the folder accepts it (dragover, data types)
    - ~~phone top bar: search only on the search page (the bottom bar has the Search tab), under the bar and focused; the account menu sits flush right on every screen~~ (done early)
    - ~~folder toolbar: sort flush left, list/grid flush right on one line; stacked flush left when narrow~~ (done early)
    - ~~grid view shows image thumbnails instead of the image icon~~
    - ~~"Don't read contents" switch hard to see when off in dark mode; contrast test widened to the pairs the app uses~~
    - ~~folder size and file count in the details panel~~ (done early, in its own commit; the list column stays "—" for folders)
    - an abandoned upload (tab closed mid-upload; seen with `TheHighlightFilm.mp4` from the wifi-off test) hides but keeps its name for 24 h, until the janitor removes it, so renaming another file to that name says it "already exists". Record each upload's last activity (beginUpload, signParts); when a rename or upload collides with an upload idle for over an hour, discard it (abort the multipart, delete the record) and go ahead; when it's still active, say the name is held by an upload in progress instead of "already exists"
    - AI step on text-layer PDFs can hit `max_tokens` (4,000): `Clinton-Amazon-Offer-11-7.pdf` failed this way in the backfill, probably because Claude copied the document into the `text` field. For text inputs, tell it to leave `text` empty (the text is already extracted) and give a bit more room; then retry that file
  - Verify: each item's own manual check.

- [ ] **36. fix(web): accessibility and phone pass**
  - Covers: N7, N8
  - Change: fixes from a keyboard-only run through browse, upload, share and search; contrast audit of the token ramp; reduced motion; phone layout fixes.
  - Verify: automated axe checks on the main pages. Manual: a keyboard-only session and a phone session.

- [ ] **36a. docs: technical documentation for running and changing the project**
  - Covers: N5, N6 (operability)
  - Change: a `docs/` set someone (or a future session) can work from without the plan:
    - `docs/architecture.md`: components and how a request, an upload and a processing run flow; data model; access model (drives, roles, shares, links, API keys); search ranking; processing, AI, privacy and masking.
    - `docs/operations.md` (started with the alarms): deploys (CI and manual), rollback, secrets and key rotation (Mongo URI, Claude key, clang-auth keys), the janitor and processing queue (redriving the dead-letter queue, retrying failed files), one-off data scripts (the `.tmp.ts` pattern, dry runs first), the perf check, Atlas tier and storage, the Netlify production branch, and what to do for each alarm.
    - `docs/development.md`: local setup, the AWS Emulator and Atlas Local tests, schema and codegen, conventions.
    - `docs/security.md`: auth with clang-auth, what API keys can't do, "Don't read contents", masking and its limits, what goes to Anthropic.
    - `README.md` links into these; `AGENTS.md` points sessions to them.
  - Verify: each runbook step was run once, or is marked untried; links resolve.

- [ ] **37. docs: close out family-drive-v1 plan**
  - Change: check nothing durable is left only in the plan (36a wrote the docs); offer ADRs for Lambda-in-this-repo and the search ranking; delete `docs/plans/2026-12-21-feat-family-drive-v1/`; open the PR into `develop`.
  - Verify: links resolve; the plan folder is gone.

## Coverage

| Requirement        | Tasks          |
| ------------------ | -------------- |
| R1                 | 5              |
| R2                 | 4, 5           |
| R3                 | 21, 22         |
| R4                 | 7              |
| R5–R8              | 8, 12          |
| R9                 | 24, 25, 26     |
| R10, R11           | 8, 12          |
| R12–R14            | 9, 11          |
| R15                | 13, 14         |
| R16                | 15             |
| R17                | 13, 14         |
| R18, R19           | 18, 19         |
| R20                | 20             |
| R21                | 30             |
| R22                | 20             |
| R23                | 19             |
| R24, R25, R27      | 24, 25         |
| R26                | 26             |
| R28–R31            | 21, 22         |
| R32–R34            | 23             |
| R35                | 16, 21         |
| R36, R37, R39      | 27             |
| R38                | 10             |
| R40, R44           | 16, 17         |
| R41, R42, R45, R46 | 16             |
| R43                | 17             |
| R47, R51           | 28             |
| R48–R50            | 29             |
| R52–R54            | 31             |
| R55                | 31a            |
| R56, R57           | 31b            |
| N1                 | 7, 21          |
| N2                 | 6, 20          |
| N3                 | 4, 23          |
| N4                 | 32             |
| N5                 | 6, 13          |
| N6                 | 29, 33         |
| N7, N8             | 10, 34, 35, 36 |
| N9                 | 18             |
