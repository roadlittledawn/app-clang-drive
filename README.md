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

See [AGENTS.md](AGENTS.md) for the repo layout.
