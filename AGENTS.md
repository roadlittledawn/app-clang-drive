# AGENTS.md

Clang Drive: a private, invite-only file storage app for the family (a Google Drive/Dropbox replacement).

## Layout

npm workspaces:

| Workspace | What | Runs on |
|---|---|---|
| `web/` | Next.js App Router + Tailwind UI. No server-side data access; talks to the API. | Netlify, `drive.clintonlangosch.com` |
| `api/` | Fastify + Mercurius GraphQL API, plus the processor and janitor Lambdas. | AWS Lambda (arm64, Node 24), `api.drive.clintonlangosch.com` |
| `mcp-server/` | Local stdio MCP server that wraps the API with a clang-auth API key (see its README). | Your machine |
| `infra/` | AWS SAM template for the `clang-drive` stack (us-west-2). | GitHub Actions deploy |

`web/AGENTS.md` holds Next.js's own agent rules. This Next.js version is newer than most training data, so read `node_modules/next/dist/docs/` before writing web code.

## Commands

Run from the repo root:

- `npm run dev`: the web app on http://localhost:3000
- `npm run dev:api`: the API on http://localhost:4100 (`/graphql`, `/health`)
- `npm run dev:api:local` and `npm run dev:local`: the whole app on local services, signed in, at http://drive.localtest.me:3000 (setup in `docs/development.md`)
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`: what CI runs
- `AWS_PROFILE=admin npx tsx api/scripts/perf.ts seed|measure|remove`: the N4 check (100k items in a "Perf test" drive of the MCP key's owner, p95 through the deployed API). Run `seed --dry-run` first; always `remove` after.

## Conventions

- Branches: `<type>/<slug>` → `develop` → `main`. Conventional commits.
- Tests: Vitest, next to the code (`*.test.ts`) or in `__tests__/`.
- The API owns all validation and authorization. The web app and the MCP server are both clients of it.
- Active plan: `docs/plans/` (deleted when the work ships). Choices to look at again later: `docs/decisions-to-revisit.md`.
- Text read from files is masked by `api/src/processor/redact.ts` before it's stored or sent to AI: our patterns, then the pinned openredaction library limited to `LIBRARY_TYPES`. To catch something new, add a pattern or a type there and a case to its test. Upgrade the library only on purpose (see `docs/decisions-to-revisit.md`).

## GraphQL types

The API's schema is exported to `api/schema.graphql` (`npm run schema -w api`; a test fails when it's stale). The web app's types are generated from it into `web/src/gql/` (`npm run codegen -w web`; CI fails when they're stale). Write web queries with ``graphql(`...`)`` from `@/gql` and pass them to `gql()`.

## Docs

Read these before changing the matching area:

- [`docs/requirements.md`](docs/requirements.md): what the app does. The R and N numbers in code and tests refer to it, so update it when behavior changes.
- [`docs/architecture.md`](docs/architecture.md): components, the request, upload and processing flows, data model, access model, search ranking, privacy and masking.
- [`docs/development.md`](docs/development.md): local setup, the S3 (AWS Emulator) and search (Atlas Local) tests, schema and codegen, conventions.
- [`docs/operations.md`](docs/operations.md): deploys, rollback, secrets, the queue and janitor, one-off data scripts, alarms.
- [`docs/security.md`](docs/security.md): sign-in, roles, what API keys can't do, "Don't read contents", masking, what goes to Anthropic.

Tests that need the AWS Emulator or Atlas Local skip when those aren't running. Run both before calling API work done:

    ( . ~/.aws/emulator/9297.env && export ATLAS_LOCAL_URI="mongodb://127.0.0.1:27018/?directConnection=true" && npm test -w api )

Production data changes go through a throwaway `api/scripts/*.tmp.ts` with a dry run first (see operations.md), and only with the user's go-ahead.
