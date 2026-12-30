# Clang Drive: Requirements

What Clang Drive does, as built in v1 (December 2026). The code and tests cite these numbers (R1–R61 for features, N1–N12 for qualities). Origin: roadlittledawn/childhood-archive#1. How it's built is in [architecture.md](architecture.md).

When a change adds or alters behavior, update the requirement here in the same PR, and add new ones at the end of their section with the next free number.

## Problem

Family files are spread across Google Drive, Dropbox and a git repo of scans (childhood-archive), with no single place the family controls. Clang Drive is a private, invite-only file storage web app for the user and family members. It keeps files in the user's own S3 bucket, can be shared among family members, and is searchable well enough to replace the commercial drives.

## Decisions

Settled during planning, with the reason. Don't reopen these without one.

| Topic | Decision | Why |
|---|---|---|
| Repo | `roadlittledawn/app-clang-drive` (new repo) | Matches the `app-*` naming. childhood-archive stays a separate content repo. |
| Domain | `drive.clintonlangosch.com`, clang-auth app slug `drive` | clang-auth cookies only reach subdomains |
| Auth | clang-auth, invite-only (users come from grants) | Standard. No sign-up or login of our own. |
| Hosting | Web UI on Netlify. Backend is an AWS Lambda service at `api.drive.clintonlangosch.com`, kept in this repo as a workspace. | User's choice (changed during design). Lambda removes Netlify's function limits for processing, uses IAM roles instead of access keys, and gives future consumers (import scripts, other apps) a stable API. |
| Stack | TypeScript, Next.js App Router, Tailwind, Vitest, GitHub Actions; Fastify + Mercurius (GraphQL) on Lambda, deployed with SAM | dev-standards Defaults for the UI and for dedicated services |
| Database | MongoDB Atlas | Default; also hosts the search engine |
| Search engine | MongoDB Atlas Search | Fuzzy, prefix and weighted multi-field search on the existing database |
| Object storage | AWS S3, private bucket, presigned URLs | Issue requirement; same pattern as clang-photo-manager |
| Ownership | Each user has **My Files**. Any user can create **shared drives** and add registered users as members. | Works like Google Drive's personal and shared drives |
| Shared drive roles | Manager / Editor / Viewer. Files belong to the drive, not the uploader. The last manager can't leave or be removed until they promote someone. App `admin` can reassign managers. | No drive is ever left without an owner. Content stays when a member leaves. |
| Item sharing | Any file or folder can be shared with registered users (Viewer/Editor) and through expiring view-only public links. Sharing a folder covers everything in it. | User's choice |
| "Author" in search | The owner/uploader | User's choice |
| Search scope v1 | Metadata plus text extracted from documents and OCR'd from images | Makes scanned keepsakes findable |
| AI | A local MCP server (`mcp-server/` workspace), plus in-app enrichment on upload (OCR, description, tags). **No in-app chat.** | dev-standards: local MCP is the default and in-app chat harnesses are Avoid |
| Trash | 30-day retention, then permanent deletion | Common default; easy to change |
| Quotas | None in v1; usage is shown | Family use with a small user count |
| Max file size | 5 GB | Covers family videos. Needs multipart upload. |

## Functional requirements

### Access

- **R1.** Visiting the app without a valid clang-auth session sends the user to the clang-auth login and returns them afterward.
- **R2.** Only users with a `drive` grant can use the app. Others see an "ask for access" page.
- **R3.** The user picker for sharing and membership lists only registered users with a `drive` grant.

### Drives and folders

- **R4.** Each user has a personal **My Files** drive that only they can see, unless they share items from it.
- **R5.** Any user can create a shared drive with a name.
- **R6.** The creator becomes its first Manager.
- **R7.** A Manager can add members, remove members, and change members' roles (Manager, Editor, Viewer).
- **R8.** A Manager can rename a shared drive.
- **R9.** A Manager can delete a shared drive. Its contents go to that drive's trash.
- **R10.** The last Manager of a shared drive can't leave, be removed, or be demoted. The app shows them why.
- **R11.** An app `admin` can make any member of any shared drive a Manager.
- **R12.** Users with edit rights can create, rename and move folders, nested to any depth.
- **R13.** Users browse a drive as a folder tree, with breadcrumbs and a list or grid view.
- **R14.** Folder listings can be sorted by name, modified date, size or type.

### Files

- **R15.** Users with edit rights can upload files by file picker or by drag and drop.
- **R16.** Users can upload a whole folder, and its structure is preserved.
- **R17.** Uploads of up to 5 GB per file succeed. Progress shows per file, and failed files can be retried.
- **R18.** Users with edit rights can rename and move files.
- **R19.** Users with edit rights can edit a file's description and tags.
- **R20.** Anyone with access can download a file.
- **R21.** Anyone with access can download a folder as a zip.
- **R22.** Images, PDFs, video, audio, plain text or markdown, and Word files (`.docx`, `.doc`) preview in the browser. Other types offer a download. *(Word files added 2026-12-29)*
- **R23.** Each file shows its details: name, type, size, owner/uploader, location, created and modified dates, last editor, description, tags, and who it's shared with.
- **R58.** A Word preview shows the document's text with its basic formatting: headings, bold and italics, alignment, lists, tables and embedded images. Page breaks and fonts may differ from Word. *(added 2026-12-29)*
- **R59.** Word previews work everywhere other previews do: folders, Recent, Shared with me and public links. *(added 2026-12-29)*
- **R60.** A Word file that is over 20 MB, damaged or password-protected shows a short message and a Download button. *(added 2026-12-29)*
- **R61.** Links inside a previewed Word file can't be followed. *(added 2026-12-29)*

### Trash

- **R24.** Deleting a file or folder moves it to its drive's trash.
- **R25.** Items in trash can be restored to their original location. If that location no longer exists, they restore to the drive root.
- **R26.** Items are permanently deleted, including their stored bytes, 30 days after being trashed.
- **R27.** Items can be permanently deleted by hand earlier. In My Files that's the owner; in a shared drive, a Manager.

### Sharing

- **R28.** The owner of a My Files item, or a Manager of a shared drive, can share any file or folder with registered users as Viewer or Editor.
- **R29.** They can change and revoke these shares.
- **R30.** Sharing a folder gives the same access to everything inside it, including items added later.
- **R31.** Items shared with a user appear in their **Shared with me** view, with who shared it and when.
- **R32.** The same people (R28) can create a view-only public link for a file or folder, with an expiry date.
- **R33.** They can revoke a public link.
- **R34.** Anyone with a valid public link can view and download without signing in. An expired or revoked link shows a "link unavailable" page.
- **R35.** Users never see, in any view or search result, items they have no access to.

### Home and views

- **R36.** The home page shows **Recent**: the files most recently uploaded or edited in any location the user can access, newest first.
- **R37.** Recent can be filtered to "by me".
- **R38.** The navigation offers My Files, each shared drive the user belongs to, Shared with me, Recent and Trash.
- **R39.** The app shows total storage used: per drive, and overall for an app admin.

### Search

- **R40.** A single search box searches name, owner/uploader, folder path, file type, tags, description and extracted text, all at once.
- **R41.** Results are ranked by relevance. A match on the name ranks above a match on tags or description, which ranks above a match only in extracted text.
- **R42.** Search tolerates small typos and matches partial words as the user types.
- **R43.** Results show the match's location. For text matches, they show a short highlighted snippet.
- **R44.** Results can be filtered by type, owner, drive or location, and modified date range.
- **R45.** Search covers only items the user can access (R35) and excludes trashed items.
- **R46.** A newly uploaded file can be found by name within a minute. Its extracted text becomes searchable once processing finishes.

### Enrichment (AI)

- **R47.** After upload, text is extracted from PDFs and common document formats and becomes searchable.
- **R48.** After upload, images and scanned PDFs are OCR'd, and the text becomes searchable.
- **R49.** After upload, images and documents get an AI-generated description and suggested tags.
- **R50.** Users can edit or remove AI-generated descriptions and tags. AI-generated values are marked as such.
- **R51.** A file's details show its processing status (pending, done, failed). A failed file can be retried.

### Agent access (MCP)

- **R52.** A local MCP server lets Claude list, search and read metadata or extracted text of the files the API key's user can access.
- **R53.** The MCP server lets Claude create folders, rename and move items, and edit descriptions and tags, so it can help organize.
- **R54.** The MCP server can't delete anything and can't create public links.
- **R55.** The MCP server can upload files and folders from the user's computer, but only after showing exactly what it will upload and where, and getting the user's go-ahead. *(added 2026-12-23)*
- **R56.** An editor can turn on "Don't read contents" for a file or folder; it covers everything inside a folder, including later uploads and things moved in. Those files' words aren't read for search or sent to AI, anything already read from them (text, AI descriptions and tags) is forgotten, and details people entered stay. Turning it off reads them again. It can be set as a file is uploaded, so the file is never read: from the web app's Upload menu ("Files, unread…", "A folder, unread…") or an MCP upload. *(added 2026-12-23; upload option 2026-12-24)*
- **R57.** Sensitive numbers found in text (Social Security and tax ID numbers, card and account numbers, ID numbers, passwords and keys) are masked before the text is stored or sent to AI, keeping the last four characters where that helps recognize them. *(added 2026-12-23)*

## Non-functional requirements

- **N1. Security:** every API operation checks the caller's access to the specific item. Tests cover allowed and denied cases for each role and share type.
- **N2. Security:** the S3 bucket is private. Browsers only receive presigned URLs. Download URLs expire within 1 hour, and upload URLs are scoped to a single object.
- **N3. Security:** state-changing requests authenticated by cookie check `Origin`. Public-link tokens are unguessable (≥128 bits).
- **N4. Performance:** folder listings and search results return within 1 s at p95 for libraries of 100k items.
- **N5. Durability:** stored bytes are never lost through app actions other than permanent deletion (R26/R27). An upload counts as complete only once S3 confirms it.
- **N6. Cost:** runs on free or low tiers (Netlify, Atlas free/flex, S3 Standard). AI enrichment cost per file is bounded and can be switched off.
- **N7. Accessibility:** core flows (browse, upload, share, search) work by keyboard and meet WCAG 2.2 AA contrast.
- **N8. Responsive:** browsing, preview, search and sharing work on a phone browser.
- **N9. Data model:** file metadata can hold the childhood-archive `catalog/*.yaml` fields (date, people, place, description), so a later import maps cleanly.
- **N10. Security:** nothing in a previewed Word file can run script, reach the app's page or session, or load anything from the network.
- **N11. Privacy:** previewing a Word file sends its contents to no one. The browser gets them straight from S3, as for other previews.
- **N12. Performance:** the Word libraries load only when a Word file is opened.

## Out of scope

- File version history and restoring older versions (later)
- Replacing a file's content in place
- Bulk import from Google Drive, Dropbox or childhood-archive (likely later; see N9)
- Desktop or mobile sync clients, and offline access
- Editing documents in the browser, and real-time collaboration
- An in-app AI chat assistant
- Semantic/vector search
- Per-user storage quotas
- Stars/favorites, comments, notifications or email when something is shared
- Public links with edit or upload rights

## Open and later

Not done in v1, or done partly. Pick these up as new work.

- **R3, the people picker:** it lists people who have signed in with a `drive` grant. Anyone else is added by email, and the share or membership waits for their first sign-in. A clang-auth endpoint that lists an app's grants would close the gap. That's a cross-repo change.
- **Recent** counts uploads and edits only, not files you opened. Open: should opening count?
- **Moves between drives:** moves stay within one drive (from My Files into a shared drive, for example, isn't possible).
- **Environments:** production plus local only. Netlify previews on `*.netlify.app` can't receive the sign-in cookie. Add a `dev` stack (`api.dev.drive.`) if one is needed.
- **MCP uploads** leave out empty folders. The web app creates them (`createFolderPath`).
- **Old Word files (`.doc`):** they preview, but the processor doesn't read them, so their text isn't searchable and they get no AI description or tags. `word-extractor` read a test file correctly. Existing files would need queuing again.
- **Previews of `.rtf`, `.odt`, Pages, Excel and PowerPoint files:** these offer a download.
- **Video and audio:** no thumbnails or transcripts yet. HEIC files are skipped by the processor, so they get no thumbnail or text.

## Success criteria

- A family member signs in at drive.clintonlangosch.com, uploads a folder of scans, and finds one of them by searching a misspelled word that appears only in the scanned text.
- The user creates a "Family" shared drive, adds two members, and they see and use it. A file shared from My Files shows up in the recipient's Shared with me.
- A Claude Code session with the MCP server can find files and reorganize a folder, and can't delete anything.
