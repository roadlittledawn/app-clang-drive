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
