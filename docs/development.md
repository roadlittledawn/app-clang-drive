# Development

How to work on Clang Drive locally. How it's built is in [architecture.md](architecture.md).

## Setup

Requires Node 24 (`mise.toml`) and Docker for the database and S3 tests.

```sh
npm install
cp .env.example .env.local     # every variable the app reads is listed there
npm run dev:api                # API on http://localhost:4100 (/graphql, /health)
npm run dev                    # web on http://localhost:3000
```

- **Without `MONGODB_URI`** the API starts and answers `/health` and `hello`, but nothing that needs data. Point it at Atlas Local (below) for a working API.
- **To use the app signed in,** run it all locally (next section). The production `ca_access` cookie is set on `.clintonlangosch.com`, so it never reaches `localhost`.
- **Without `FILES_BUCKET`**, uploads and downloads fail. Without `PROCESSING_QUEUE_URL`, uploads finish but aren't processed.

## Run the whole app locally

Signed in, with uploads and previews, and nothing from production: clang-auth's local mode, Atlas Local and the AWS Emulator. It needs Docker, and Rust for clang-auth.

Once:

1. Set up clang-auth's local mode (the quickstart in the README of `service-clang-auth-claude`).
2. With clang-auth running, register this app and give its dev user access. In that repo:

   ```sh
   cargo run -q -p clang-auth-cli -- app create drive --name "Clang Drive" --origin http://drive.localtest.me:3000
   cargo run -q -p clang-auth-cli -- grant set dev@localtest.me drive --role user
   ```

Each time:

1. Start Atlas Local and the AWS Emulator ([below](#s3-tests-aws-emulator)), and clang-auth (`make dev` in its repo).
2. `npm run dev:api:local`, then `npm run dev:local` in a second terminal.
3. Open <http://drive.localtest.me:3000> and sign in as `dev@localtest.me` / `devpassword123`.

- `dev:api:local` (`api/scripts/dev-local.ts`) uses fixed local addresses and only the emulator's credentials, whatever the shell or `.env.local` says. It creates the bucket, its CORS rules, the indexes and the search index.
- **Files go through a small HTTP forwarder** on `127.0.0.1:9298`. Browsers don't trust the emulator's certificate, which changes at every start, and the emulator refuses browser requests to presigned URLs ([aws-emulator#51](https://github.com/aws/aws-emulator/issues/51)). So CORS on file requests is the forwarder's here, not the bucket's.
- **The emulator forgets its files when it stops**, but Atlas Local keeps the items. After restarting the emulator, restart `dev:api:local` and upload again; older files are listed but won't open.
- **Uploads aren't processed:** no text, thumbnails or AI.
- **Copy buttons don't work:** browsers allow the clipboard only on `https` and `localhost`.

## Checks

From the repo root, the same as CI (`.github/workflows/ci.yml`):

```sh
npm run typecheck && npm run lint && npm test && npm run build
```

CI also fails when the generated GraphQL types are stale (below). It runs the S3 and search tests against real emulators, so they never skip there.

- **API tests:** Vitest. They run the Fastify app in-process with `inject`, against Atlas Local and the AWS Emulator, signing tokens with a local key in place of clang-auth (`api/src/test/tokens.ts`).
- **Web tests:** Vitest with Testing Library. Component tests need a `// @vitest-environment jsdom` first line.
  - `expectAccessible()` from `web/src/test/axe.ts` runs axe-core's WCAG 2.2 A/AA and best-practice rules on what's rendered. Every main view's tests call it once.
  - Color contrast is checked separately, on the design tokens, in `web/src/app/tokens.test.ts`. Add a pair there when you put a new text or control color on a new background.
- **MCP server tests:** each tool runs through an in-memory MCP client (`npm test -w mcp-server`).

### S3 tests (AWS Emulator)

The upload tests run against the [AWS Emulator](https://github.com/aws/aws-emulator) and skip when it isn't running. On macOS it runs in Docker:

1. Build the image and start it on loopback, as in the emulator's container guide (`docker run … -p 127.0.0.1:9297:9297 … aws-emulator`).
2. Put the connect variables in `~/.aws/emulator/9297.env`:
   - `AWS_ENDPOINT_URL=https://127.0.0.1:9297`
   - the emulator's `config` and `emulator_credentials` files
   - `AWS_REGION=us-east-1`
   - `NODE_EXTRA_CA_CERTS` set to its `ca.pem`
   - the real AWS credential variables unset
3. `( . ~/.aws/emulator/9297.env && npm test -w api )`

The tests use only a loopback endpoint, so they can't reach real AWS. Never commit the emulator's per-run config, credentials or `ca.pem`.

### Search tests (Atlas Local)

Search runs on Atlas Search, so its tests, including the relevance fixture in `api/src/search/relevance.fixture.ts`, need [MongoDB Atlas Local](https://hub.docker.com/r/mongodb/mongodb-atlas-local). They skip when it isn't running.

1. `docker run -d --name atlas-local -p 127.0.0.1:27018:27017 mongodb/mongodb-atlas-local:8`
2. `ATLAS_LOCAL_URI="mongodb://127.0.0.1:27018/?directConnection=true" npm test -w api`

Both together:

```sh
( . ~/.aws/emulator/9297.env && export ATLAS_LOCAL_URI="mongodb://127.0.0.1:27018/?directConnection=true" && npm test -w api )
```

A change to the query's boosts shows up in the query builder's snapshot. Check it against the relevance fixture before accepting it. After changing the index definition, apply it to production ([operations.md](operations.md#search-index)).

## GraphQL schema and types

The API's schema is code-first: each area's resolver module (`api/src/<area>/resolvers.ts`) carries its SDL. To change the schema:

1. Edit the SDL and resolvers.
2. `npm run schema -w api` exports `api/schema.graphql`. A test fails when it's stale.
3. `npm run codegen -w web` generates the web app's types in `web/src/gql/`. CI fails when they're stale.
4. In the web app, write queries with ``graphql(`...`)`` from `@/gql` and pass them to `gql()`. Data hooks use TanStack Query (`web/src/lib/hooks/`).

Keep schema changes additive: the web app and the MCP server may be a deploy behind the API.

## Conventions

- **Branches:** `<type>/<slug>` → `develop` → `main`, with conventional commits.
- **Tests** sit next to the code (`*.test.ts`) or in `__tests__/`.
- **The API owns all validation and authorization.** The web app and the MCP server are both clients of it. Every resolver goes through `effectiveRole` and `can` (`api/src/access/roles.ts`). A new action gets a row in that table and in its tests.
- **Errors:** throw `gqlError(code, message)`. Messages are shown to people, so write them in plain words.
- **Masking:** to catch a new kind of sensitive number, add a pattern to `api/src/processor/redact.ts`, or a type to its `LIBRARY_TYPES`, plus a case to `redact.test.ts`. Upgrade the openredaction library only on purpose ([decisions-to-revisit.md](decisions-to-revisit.md)).
- **Next.js:** this version is newer than most training data. Read `node_modules/next/dist/docs/` before writing web code (`web/AGENTS.md`).
- **UI:**
  - Colors come from the tokens in `web/src/app/globals.css`, which use OKLCH and `light-dark()`.
  - Headings use Schibsted Grotesk (`font-display`), and the interface uses Atkinson Hyperlegible Next. The wordmark's color sweep stops under Reduce motion.
  - Every clickable control gets the pointer cursor, through a global rule.
- **Planning:** an active plan lives in `docs/plans/` and is deleted when the work ships. Choices to look at again later go in `docs/decisions-to-revisit.md`.
