# Security

Who can reach what in Clang Drive, and where family files go. The access rules in detail are in [architecture.md](architecture.md#access-model).

## Sign-in (clang-auth)

- Clang Drive has no accounts of its own. Sign-in is through clang-auth, which sets a `ca_access` JWT cookie on `.clintonlangosch.com`.
- The API verifies every request's token itself: the signature (against clang-auth's JWKS), the issuer, the expiry, and a grant for the `drive` app. The token comes from the cookie, or from `Authorization: Bearer`. A malformed Bearer token is refused outright, never retried with the cookie.
- The web app's `proxy.ts` only decides where to send page loads. It sends you to clang-auth without a token, or to "ask for access" without a grant. The API is the authority.
- **Invite only:** only people with a `drive` grant in clang-auth get in. Without one, a valid clang-auth account sees the "ask for access" page.
- **CSRF:** CORS allows only `https://drive.clintonlangosch.com`, with credentials, never `*`. Mutations authenticated by the cookie must carry an allowed `Origin`. GraphQL is POST with JSON only, which forces a preflight. Bearer requests skip the Origin check, since a browser can't attach them on its own.

## Files and links

- **The bucket is private,** with Block Public Access on, SSE-S3 encryption and versioning. Only the three Lambdas' roles can reach it. There are no IAM users or access keys.
- Browsers get presigned URLs only. Downloads last 15 minutes (zip links 1 hour), and each upload URL covers one object (N2).
- **No file is ever served from the app's own origin.** HTML and SVG are always downloads, never shown inline, so a file can't run script as the app.
- **Word previews** are drawn by the app's own code into an iframe with `sandbox="allow-same-origin"` and no `allow-scripts`, whose own Content-Security-Policy allows only images and fonts embedded in the file. So nothing in a document can run, or load from the network. Links lose their address. **Never add `allow-scripts`:** together with `allow-same-origin` it would let a document run code as the app. The cost is that in Safari, Esc and the arrow keys stop working after a click inside the document.
- **Public links** use a 256-bit random token. Only its SHA-256 is stored, so the link is shown once. Each link has an expiry of at most a year, and can be revoked.
  - A link reaches only its item and what's inside it, never the trash.
  - Each IP is rate-limited to 300 requests in 5 minutes, and 20 bad tokens in 10 minutes. The API stage as a whole is throttled at 25 requests a second (bursts of 50).
  - The `/s/<token>` page sends no referrer and asks search engines not to index it.
- **Web headers:** `nosniff`, `X-Frame-Options: DENY`, a strict referrer policy, and a permissions policy that turns off the camera, microphone and location.

## Roles

- Every operation checks the caller's role on that specific item (N1). Tests cover every role and action, and the allowed and denied cases for shares and links.
- **App admins get no access to files.** They can only make an existing member of a shared drive a manager.
- Only managers and owners can share, make public links, or delete for good.

## API keys (the MCP server)

A clang-auth API key (`ca_key_…`) acts as you, with your roles. It's exchanged for 15-minute tokens marked `amr: ["api_key"]`. Whatever your role, the API refuses these tokens for:

- moving anything to the trash, deleting for good, or deleting a drive
- changing drive members
- sharing, or making or revoking public links
- turning "Don't read contents" **off** (turning it on is allowed)

So a prompt can't talk an agent into deleting or exposing files, and the MCP server's own tool list isn't what keeps those out. Uploads through the MCP server need a plan you've approved first ([mcp-server/README.md](../mcp-server/README.md#uploads-always-ask-first)). The key lives in the gitignored `mcp-server/.env`. Revoke it at `auth.clintonlangosch.com/keys?app=drive` to stop all access.

## "Don't read contents"

Editors can set it on any file or folder (R56). For that item and everything inside it, including files added later:

- no text is read from files, and nothing is sent to Claude
- text already read, and AI descriptions and tags, are deleted
- names, sizes, dates and the details people typed are kept, and are still searchable

Use it for tax returns, IDs, medical and bank papers. It's the real protection; masking (below) is a backstop.

It can also be set as a file starts uploading (`skipContents` on `beginUpload`), so the processor never reads the file at all. The web app's Upload menu offers it ("Files, unread…" and "A folder, unread…"; drag and drop doesn't), and the MCP server's `upload_files` uses it when you ask for files to stay unread (`dont_read_contents`). Setting it on a file after its upload finishes leaves a moment in which the processor may already have read the file and sent it to Claude.

## Masking

Text read from files is masked before it's stored or sent to Claude, and Claude's answers are masked before they're stored (`api/src/processor/redact.ts`). It covers:

- SSNs, and card numbers that pass the Luhn check
- account, passport, licence and Medicare numbers, and passwords, when labelled
- keys, tokens, crypto addresses and health-plan numbers, through the openredaction library

**Its limits:**

- Scans and photos go to Claude as images, so masking can't hide numbers in them from Claude. Only Claude's answer is masked.
- A bare number with no label and no distinctive format (a 9-digit SSN written as `123456789` with nothing next to it) gets through.
- Long numbers that happen to pass the Luhn check, such as order numbers, get masked too.

Details and the reasons for the two passes are in [decisions-to-revisit.md](decisions-to-revisit.md#masking-only-sees-text-and-runs-two-passes).

## What goes to Anthropic

Only the processor's AI step sends anything, and only when it's on, under its limits, and the file isn't in a "Don't read contents" folder. For each such file it sends:

- the file's **name**
- for files with text: the first 20,000 characters, **after masking**
- for images: the image, resized, as JPEG, **not masked**
- for scanned PDFs: the pages, up to 20 at a time and 200 in all, **not masked**

It asks for a description and tags, and for images and scans the text too. Nothing else is sent: no folder paths, people, other files, or who uploaded it. The key is the family's own Claude Console key, so the Console organization's data settings apply.

To stop it, turn the AI step off ([operations.md](operations.md#processing-and-the-ai-step)). Text extraction and thumbnails keep working without it.

## Secrets

- **On AWS:** the Mongo connection string and the Claude key are SSM SecureString parameters, read by the Lambdas at runtime. The template and committed config hold no account IDs, ARNs or keys. `samconfig.local.toml` is gitignored.
- **GitHub Actions** deploys through OIDC, with no stored AWS keys. The secrets hold only ARNs, the account ID and the alert email.
- **Netlify** holds only public config: the API URL and the clang-auth URL.
- **Locally:** `.env.local` and `mcp-server/.env` are gitignored, and `.env.example` lists every variable.
- How to rotate each one is in [operations.md](operations.md#secrets-and-keys).

## Known gaps

- Atlas accepts connections from any IP (`0.0.0.0/0`), because Lambda has no fixed IP and the Free tier has no private endpoints. Access depends on a strong password, a database user limited to `clang-drive`, and TLS.
- The MCP server can upload any file your user account can read ([decisions-to-revisit.md](decisions-to-revisit.md#mcp-uploads-can-read-any-file-on-the-computer)).
- The people picker lists only people who have signed in. Anyone else is added by email, and the membership or share waits for their first sign-in.
