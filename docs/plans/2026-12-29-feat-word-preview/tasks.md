# Word file previews: Tasks

Plan: [requirements](requirements.md)

## Approach

The feature itself is web app only, with no API, schema or infrastructure changes: the link the API already returns can be fetched, even for types it sends as attachments.

- **Isolation (N10).** The document is shown in an iframe with `sandbox="allow-same-origin"` and no `allow-scripts`. The app's code renders into it from outside; nothing inside can run. The frame's own CSP is `default-src 'none'`, with inline styles and `data:`/`blob:` images and fonts allowed, so nothing loads from the network. Links lose their `href`.
- **Keyboard.** Key presses inside an iframe don't reach the page around it, so the frame passes Esc and ← → on to the preview. Safari runs no listeners in a frame without scripts, so there those keys stop working after a click inside the document. Accepted: allowing scripts would undo the isolation.
- **Trying real files.** The app runs locally against clang-auth's own local mode (`service-clang-auth-claude`), Atlas Local and the AWS Emulator. The user uploads a few `.doc` files to that empty local drive. No production data, and no change to the app's auth code.

## Tasks

- [x] **1. chore(dev): run the app locally, signed in**
  - Covers: groundwork for checking R22, R58–R61 and N8
  - Change: `npm run dev:api:local` and `dev:local`; a dev script that sets up the bucket and indexes, and forwards file requests to the emulator over plain HTTP, since browsers don't trust its certificate and it refuses their requests (aws-emulator#51); run the API's dev scripts bundled, which also fixes `npm run dev:api` (it crashed on two copies of graphql); allow `drive.localtest.me` in Next's dev server; steps in `docs/development.md`
  - Verify: repo checks; manual: sign in at `http://drive.localtest.me:3000`, upload a `.txt` file and preview it

- [x] **2. feat(web): preview .doc files (R22, R58)**
  - Covers: R22, R58, R59, R60, R61, N7, N10, N11, N12
  - Change: add `@file-viewer/doc` at an exact version; a sandboxed `WordPreview` component, loaded on demand; a `word` kind for `doc` in `previewKind`, with the 20 MB cap; a download message for files that can't be read; tests for the frame's sandbox and CSP, links, Esc and arrow keys, size cap and damaged files
  - Verify: `npm test -w web` and the other repo checks; manual: upload 5 or so real `.doc` files to the local app and open them, including one with a list. **If they don't read well, stop and choose again.**

- [ ] **3. feat(web): preview .docx files (R22, R58)**
  - Covers: R22, R58, R59, R60, R61, N10, N11, N12
  - Change: add `docx-preview`, loaded only for `.docx`, rendering into the same frame; add `docx` to `previewKind`; tests for headings, a table, an embedded image, a link and a damaged file
  - Verify: `npm test -w web` and the other repo checks; manual: open a `.docx` with a table and an image in the local app, signed in and through a public link

- [ ] **4. fix(web): fit Word previews to phone screens (N8)**
  - Covers: N7, N8
  - Change: page margins and widths shrink on narrow screens, text wraps, and wide tables scroll on their own; add an accessibility check
  - Verify: `npm test -w web`; manual: the local app at phone width, in light and dark mode

- [ ] **5. docs: close out word-preview plan**
  - Change: update R22 and add R58–R61 and N10–N12 in `docs/requirements.md`, with `.doc` text search under "Open and later"; update previews in `docs/architecture.md` and the frame's isolation in `docs/security.md`; record the young `.doc` library and how to upgrade it in `docs/decisions-to-revisit.md`; delete `docs/plans/2026-12-29-feat-word-preview/`; open the PR into `develop`
  - Verify: links resolve and the plan folder is gone; manual, once it reaches production: a college `.doc` on desktop and phone, and a `.docx` through a public link

## Coverage

| Requirement | Tasks |
|---|---|
| R22 | 2, 3 |
| R58 | 2, 3 |
| R59 | 2, 3 |
| R60 | 2, 3 |
| R61 | 2, 3 |
| N7 | 2, 4 |
| N8 | 4 |
| N10 | 2, 3 |
| N11 | 2, 3 |
| N12 | 2, 3 |
