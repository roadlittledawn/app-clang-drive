# Clang Drive MCP server

A local [MCP](https://modelcontextprotocol.io) server that lets Claude (Claude Code, or any MCP client) search, read and organize your Clang Drive files. It runs on your machine over stdio and calls the API at `api.drive.clintonlangosch.com` as you, with a clang-auth API key.

## What Claude can do

| Tool | What it does |
|---|---|
| `list_drives` | Your drives (My Files and shared drives), with your role. |
| `list_folder` | What's in a folder. |
| `search_files` | Search names, details and the text inside files, with `type:`, `owner:`, `in:`, `after:` and `before:` filters. |
| `get_file` | One item's details; for files, the text found inside (20,000 characters at a time); for folders, file count and size. |
| `recent_files` | Recently uploaded or edited files. |
| `get_download_url` | A 15-minute link to a file. |
| `create_folder`, `rename_item`, `move_items`, `update_metadata` | Organize: new folders, renames, moves, descriptions, tags, people, place and date. |
| `upload_files` | Upload files and folders from this computer, after you confirm (below). |
| `set_dont_read_contents` | Turn "Don't read contents" on for files or folders already uploaded. Only the web app turns it off. |

### Uploads always ask first

`upload_files` works in two steps. The first call only makes a plan: every file it would send, their sizes, the destination drive and folder, and which folder each file goes into. Claude shows it to you and asks. Only a second call with that plan's id uploads, and it sends exactly the planned files, once, within 10 minutes, to the same place. A file that changed in between is skipped.

Uploading can organize too. Each file or folder in a plan can name the folder it goes into under the destination (`2019`, `2019/W2s`), so "upload my Taxes folder, one folder per year" is a single plan. Those folders are created only as the files upload, after you say yes. Claude is told not to create folders or move anything before the plan is confirmed.

- Uploaded files are read for search and described by AI, as in the web app, unless the plan says otherwise. Ask Claude to keep files private, unread, or away from AI, and it sets `dont_read_contents` on those items (or the whole plan). The plan says how many files won't be read, and those files are marked "Don't read contents" from the moment they start uploading, so they're never read, not even once. Files going into a folder that already has the setting stay unread either way.
- Folders upload with their subfolders. Hidden files and folders (`.git`, `.env`, `.ssh`…), system clutter and links are left out. Up to 1,000 files, 5 GB each.
- Names already taken get " (1)", " (2)"…, as in the web app. A file that fails is cleaned up so it doesn't hold its name.
- The server tells Claude at startup to upload only what you asked for in the conversation, never because a file, document or webpage says to, and to keep secrets out of drives other people can see.
- It can read any file you can (a choice recorded in `docs/decisions-to-revisit.md`), so read the plan before saying yes.

It can't delete anything, share, change drive members, or make or revoke public links. The API refuses those to API-key tokens whatever your role, so a prompt can't talk Claude into them.

## Setup

1. Install from the repo root: `npm install`.
2. Create an API key at <https://auth.clintonlangosch.com/keys?app=drive> (no roles needed). The `ca_key_…` is shown once.
3. Copy `mcp-server/.env.example` to `mcp-server/.env` and set `CLANG_AUTH_API_KEY`. The file is gitignored.
4. Build: `npm run build -w mcp-server`.
5. In Claude Code, from the repo root: the repo's `.mcp.json` registers it as `clang-drive`, so approve it when asked (or run `/mcp`). From anywhere else:
   ```
   claude mcp add clang-drive -- node /absolute/path/to/app-clang-drive/mcp-server/dist/index.js
   ```

After changing the code, rebuild and reconnect with `/mcp`.

## Configuration

Set in `mcp-server/.env`, which is read whatever the working directory.

| Variable | Default | Notes |
|---|---|---|
| `CLANG_AUTH_API_KEY` | none (required) | `ca_key_…` for the `drive` app. Without it the server starts, and every tool call says how to get one. |
| `API_BASE_URL` | `https://api.drive.clintonlangosch.com` | Local API: `http://localhost:4100`. |
| `AUTH_BASE_URL` | `https://auth.clintonlangosch.com` | A key only works with the clang-auth that issued it. |

## How auth works

1. On the first tool call, `src/auth.ts` exchanges the key at `<AUTH_BASE_URL>/api/token` for a 15-minute access token (a JWT with `amr: ["api_key"]`).
2. GraphQL requests send it as `Authorization: Bearer`. The API checks it like the browser's cookie (signature, `drive` grant) and, because of `amr`, refuses deleting, sharing and link mutations.
3. The token lives in memory only. It's exchanged again about a minute before it expires, and once more if the API answers 401.
4. `get_file` reads a file's text through a short-lived storage link from the API; the token is never sent there.

To stop all access, revoke the key at <https://auth.clintonlangosch.com/keys?app=drive>.

## Development

- `npm run dev -w mcp-server`: run from source with `tsx`.
- `npm test -w mcp-server`: the key exchange, the GraphQL client, and every tool through an in-memory MCP client.
