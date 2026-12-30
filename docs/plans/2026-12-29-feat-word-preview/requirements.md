# Word file previews: Requirements

Status: Approved
Date: 2026-12-29
Branch: feat/word-preview

R and N numbers continue from [docs/requirements.md](../../requirements.md), so they can move there when this ships.

## Problem

Word files (`.docx`, `.doc`) show "No preview for this kind of file", so reading one means downloading it. Many of the documents in the drive are old binary `.doc` files, which current apps and phones don't always open well.

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Where it renders | In the browser, when the file is opened | No conversion, stored copies, schedule or backfill. The server never opens the file, so "Don't read contents" (R56) still holds. |
| Turned down | Converting to PDF at upload with LibreOffice | Closer to Word's layout, but needs a container Lambda, stored PDFs and a backfill, and clashes with R56 |
| `.docx` library | `docx-preview` | Widely used, Apache-2.0, about 51 KB gzipped |
| `.doc` library | `@file-viewer/doc`, pinned to an exact version | The only free, browser-only `.doc` renderer tried. It handled a synthetic file well, apart from a list that collapsed onto one line. It's young (June 2026, one maintainer), so it's tried on real files first. |
| If the `.doc` library isn't good enough | Stop and choose again (plain text is the likely fallback) | Most of the affected files are `.doc` |
| `.doc` text in search | Separate plan | Keeps this change to the web app |

## Functional requirements

- **R22 (changed).** Images, PDFs, video, audio, plain text, markdown **and Word files (`.docx`, `.doc`)** preview in the browser. Other types offer a download.
- **R58.** A Word preview shows the document's text with its basic formatting: headings, bold and italics, alignment, lists, tables and embedded images. Page breaks and fonts may differ from Word.
- **R59.** Word previews work everywhere other previews do: folders, Recent, Shared with me and public links.
- **R60.** A Word file that is over 20 MB, damaged or password-protected shows a short message and a Download button.
- **R61.** Links inside a previewed Word file can't be followed.

## Non-functional requirements

- **N10. Security:** nothing in a Word file can run script, reach the app's page or session, or load anything from the network.
- **N11. Privacy:** previewing sends the file's contents to no one. The browser gets them straight from S3, as for other previews.
- **N12. Performance:** the Word libraries load only when a Word file is opened.
- **N7, N8 (existing).** The preview can be scrolled and closed by keyboard, and reads on a phone without sideways scrolling of ordinary text.

## Out of scope

- Editing Word files
- Matching Word's page layout exactly
- Thumbnails of Word files
- Previews of `.rtf`, `.odt`, Pages, Excel or PowerPoint files
- Searching the text inside `.doc` files, and AI descriptions and tags for them (separate plan)

## Open questions

- Does `@file-viewer/doc` render the real `.doc` files well enough, lists especially? The first task answers this, with the user judging a few of their own files.

## Success criteria

- The college `.doc` essays open and read properly on a desktop and a phone.
- A `.docx` with a table and an image previews from a public link, without signing in.
- A damaged Word file offers a download instead of a blank page.
