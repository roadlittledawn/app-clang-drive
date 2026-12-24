# Clang Drive

A private, invite-only file storage app for the family, at [drive.clintonlangosch.com](https://drive.clintonlangosch.com). Files live in a private S3 bucket. Sign-in is through clang-auth.

## Development

Requires Node 24 (see `mise.toml`).

```sh
npm install
cp .env.example .env.local   # then fill in
npm run dev:api              # API on http://localhost:4100
npm run dev                  # web on http://localhost:3000
```

Checks: `npm run typecheck && npm run lint && npm test && npm run build`.

## Docs

- [Requirements](docs/requirements.md): what it does (the R/N numbers cited in code)
- [Architecture](docs/architecture.md): how it's built, the data and access model, search ranking
- [Development](docs/development.md): local setup, tests, schema and codegen, conventions
- [Operations](docs/operations.md): deploys, rollback, secrets, processing, alarms
- [Security](docs/security.md): sign-in, roles, privacy, what goes to Anthropic
- [MCP server](mcp-server/README.md) and [infrastructure](infra/README.md)
- [Decisions to revisit](docs/decisions-to-revisit.md)

[AGENTS.md](AGENTS.md) has the repo layout and the rules for coding agents.
