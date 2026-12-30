# Decisions to revisit

Choices made on purpose that may need another look later. Each says what was decided, why, and what changing it would take.

## Details set through the MCP server count as yours, not AI's

**Decided:** 2026-12-23, with task 31 (MCP server).

When Claude edits a description, tags, people, place or date through the MCP server's `update_metadata` tool, the API saves them with `source: USER`, as if you had typed them in the web app. They don't show the AI marker, and the processor's AI step never overwrites them (it only fills fields nobody has set).

**Why:** Claude acts for you through your own API key, so for now its edits are treated as your edits.

**The tension:** R50 says values filled by AI are marked as AI. Edits through the MCP server are written by an AI, just not by the processor.

**To change it:** in the API, make `updateMetadata` save `source: AI` when the token came from an API key (`ctx.auth.viaApiKey`, from the token's `amr: ["api_key"]`). Decide too whether a later web-app edit should then turn them into `USER` values (it would, as today).

## MCP uploads can read any file on the computer

**Decided:** 2026-12-23, with task 31a (MCP uploads).

`upload_files` can upload any file or folder your user account can read; there's no list of allowed folders. Inside folders it leaves out hidden files (`.ssh`, `.env`, `.git`…) and links.

**Why:** you'd rather not maintain an allowlist. The guard is the confirmation step instead: the tool only uploads a plan you've seen and approved, and the server's instructions tell Claude to upload only what you asked for, never because a file or page says to.

**The risk:** a prompt hidden in a document Claude reads could try to get it to upload something private into a shared drive. The plan-then-confirm step means you'd see it first, but only if you read the plan.

**To tighten it:** add an `UPLOAD_DIRS` setting in `mcp-server/.env` and have `planUpload` (in `mcp-server/src/upload.ts`) refuse paths outside those folders.

## Masking only sees text, and runs two passes

**Decided:** 2026-12-23, with task 31b ("Don't read contents" and masking).

`api/src/processor/redact.ts` masks sensitive numbers in text before it's stored or sent to AI. It's a backstop; "Don't read contents" is the real protection for private papers.

**How:** our own `REDACTIONS` run first, then the [openredaction](https://www.npmjs.com/package/@openredaction/core) library (`@openredaction/core`, MIT, no dependencies, pinned to an exact version) for what's left, limited to `LIBRARY_TYPES`: IDs, accounts, cards, health numbers, crypto addresses, keys and tokens.

**Why both:** tried on the family's stored text and test cases, the library alone missed spaced SSNs, Medicare IDs and passwords. In one case it masked the word "number" and left the account number next to it visible. With all its types on, it also masked dates, ZIP codes, phone numbers, addresses and short words it took for usernames, which would break search. Our list stays the main layer; the library adds breadth (more key and token formats, health plan and brokerage account numbers).

**Limits to know:**
- Scans and photos go to AI as images, so masking can't hide their numbers from Claude. Claude's answer is masked before it's stored. Put scanned returns and IDs in a "Don't read contents" folder.
- Unlabelled numbers are only caught when their format is distinctive (123-45-6789, card numbers that pass the Luhn check). A bare 9-digit SSN or an account number with no label next to it gets through.
- A long number that happens to pass Luhn (an order or tracking number) gets masked too.

**Upgrading the library:** it's young (first release November 2025, one maintainer, frequent releases), and it reads every document, so upgrade on purpose: read the changes, run `redact.test.ts`, and dry-run it against stored text before deploying. Its webhooks, audit and server modules can send data out; only the core detector is imported.

**To revisit:** Amazon Comprehend's PII detection (`DetectPiiEntities`) finds names, addresses and unlabelled numbers using context, with no new vendor, since the data is already in AWS. It costs per character and adds a call per file.

## Old Word files are drawn by a young library

**Decided:** 2026-12-29, with Word previews.

`.doc` previews use [`@file-viewer/doc`](https://www.npmjs.com/package/@file-viewer/doc) (MIT, pinned to an exact version).

**Why:** it was the only free library we tried that draws the old binary format in the browser with its formatting, and it read the family's real files well.

**The risk:** it dates from June 2026 and has one maintainer, and it parses files other people made. The preview's frame is what contains it: whatever it draws can't run or load anything ([security.md](security.md#files-and-links)). The parser itself runs in the app's page, so a bad release could do harm there.

**Upgrading it, or `docx-preview`:** do it on purpose. Read the changes, check that it makes no network calls of its own, run `word-preview.test.tsx`, and open a few real files, in Safari too. `web/src/lib/items/word.ts` fixes up what the libraries draw (bullets, line breaks, links), and the styles in `word-preview.tsx` rely on their class names.

**To replace it:** `word-extractor` reads the text of `.doc` files without formatting. Converting to PDF at upload is the heavier option (see [architecture.md](architecture.md#why-its-built-this-way)).
