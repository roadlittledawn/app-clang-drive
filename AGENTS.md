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

## S3 tests

The API's upload tests run against the [AWS Emulator](https://github.com/aws/aws-emulator) and skip when it isn't running (CI always runs them). On macOS it runs in Docker:

1. Build the image and start it on loopback, as in the emulator's container guide (`docker run … -p 127.0.0.1:9297:9297 … aws-emulator`).
2. Put the connect variables in `~/.aws/emulator/9297.env`: `AWS_ENDPOINT_URL=https://127.0.0.1:9297`, the emulator's `config` and `emulator_credentials` files, `AWS_REGION=us-east-1`, `NODE_EXTRA_CA_CERTS` set to its `ca.pem`, and the real AWS credential variables unset.
3. `( . ~/.aws/emulator/9297.env && npm test -w api )`

The tests use only a loopback endpoint, so they can't reach real AWS.

## Search tests

Search runs on Atlas Search, so its tests (including the relevance fixture in `api/src/search/relevance.fixture.ts`) need [MongoDB Atlas Local](https://hub.docker.com/r/mongodb/mongodb-atlas-local). They skip when it isn't running; CI always runs them.

1. `docker run -d --name atlas-local -p 127.0.0.1:27018:27017 mongodb/mongodb-atlas-local:8`
2. `ATLAS_LOCAL_URI="mongodb://127.0.0.1:27018/?directConnection=true" npm test -w api`

The search index is defined in `api/src/search/index-definition.ts`. After changing it, apply it to production with `AWS_PROFILE=admin npm run search-index -w api`. A change to the query's boosts shows up in the query builder's snapshot: check it against the relevance fixture before accepting it.

