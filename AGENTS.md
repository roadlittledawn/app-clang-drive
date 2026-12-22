# AGENTS.md

Clang Drive: a private, invite-only file storage app for the family (a Google Drive/Dropbox replacement).

## Layout

npm workspaces:

| Workspace | What | Runs on |
|---|---|---|
| `web/` | Next.js App Router + Tailwind UI. No server-side data access; talks to the API. | Netlify, `drive.clintonlangosch.com` |
| `api/` | Fastify + Mercurius GraphQL API, plus the processor and janitor Lambdas (later). | AWS Lambda (arm64, Node 24), `api.drive.clintonlangosch.com` |
| `mcp-server/` | Local stdio MCP server that wraps the API (stub until later). | Your machine |
| `infra/` | AWS SAM template for the `clang-drive` stack (us-west-2). | GitHub Actions deploy |

`web/AGENTS.md` holds Next.js's own agent rules. This Next.js version is newer than most training data, so read `node_modules/next/dist/docs/` before writing web code.

## Commands

Run from the repo root:

- `npm run dev`: the web app on http://localhost:3000
- `npm run dev:api`: the API on http://localhost:4100 (`/graphql`, `/health`)
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`: what CI runs

## Conventions

- Branches: `<type>/<slug>` → `develop` → `main`. Conventional commits.
- Tests: Vitest, next to the code (`*.test.ts`) or in `__tests__/`.
- The API owns all validation and authorization. The web app and the MCP server are both clients of it.
- Active plan: `docs/plans/` (deleted when the work ships).

## GraphQL types

The API's schema is exported to `api/schema.graphql` (`npm run schema -w api`; a test fails when it's stale). The web app's types are generated from it into `web/src/gql/` (`npm run codegen -w web`; CI fails when they're stale). Write web queries with ``graphql(`...`)`` from `@/gql` and pass them to `gql()`.
