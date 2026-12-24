# infra

AWS SAM templates for Clang Drive. Everything runs in **us-west-2**.

| File | What |
|---|---|
| `template.yaml` | The `clang-drive` stack: the api Lambda (arm64, Node 24) behind an HTTP API at `api.drive.clintonlangosch.com` with its ACM certificate, the files bucket, the processing queue and processor Lambda, the daily janitor Lambda, and the alarms and budget. |
| `github-deploy.yaml` | One-time `clang-drive-github-deploy` stack: the OIDC role GitHub Actions assumes, and the CloudFormation execution role that changes the stack. |

## One-time setup

Run these with an admin profile (`--profile admin`).

**1. Deploy roles.** This stack creates GitHub's OIDC provider, which lets AWS check the tokens GitHub Actions sends, and the deploy role, which trusts only tokens from this repo's `production` environment.

- An account holds one provider per URL. If another stack already made one for `token.actions.githubusercontent.com`, add `--parameter-overrides CreateOidcProvider=false`.
- The role matches the token's `sub` claim. This repo has GitHub's "immutable subject" on, so `sub` names the repo by owner and repo IDs (`repo:roadlittledawn@2952843/app-clang-drive@1506606274:environment:production`), set by the `GitHubRepoSubject` parameter. If you move or recreate the repo, or change that GitHub setting, check `gh api repos/OWNER/REPO/actions/oidc/customization/sub` and update the parameter.
- Fixed 2026-12-24: the first CI deploy failed because the stack had assumed clang-auth made the provider (it hadn't: "the web identity token provided could not be validated"), then because the role expected the name-only `sub` ("Not authorized to perform sts:AssumeRoleWithWebIdentity"). Those two errors point at the provider and the `sub` match.

```sh
aws cloudformation deploy --region us-west-2 --profile admin \
  --template-file infra/github-deploy.yaml --stack-name clang-drive-github-deploy \
  --capabilities CAPABILITY_NAMED_IAM
aws cloudformation describe-stacks --region us-west-2 --profile admin \
  --stack-name clang-drive-github-deploy --query 'Stacks[0].Outputs' --output table
```

**2. First deploy, by hand.** Copy `samconfig.toml` to `samconfig.local.toml` (gitignored), then deploy through the execution role, as CI does:

```sh
npm run build -w api
sam deploy --config-file samconfig.local.toml --profile admin \
  --role-arn <CloudFormationExecutionRoleArn output>
```

**DNS is on Netlify, not Route 53.** `clintonlangosch.com` delegates to Netlify DNS (NS1). There's a Route 53 zone for it, but it isn't authoritative, so don't pass `HostedZoneId`. Add two records in Netlify DNS instead:

1. While the first deploy waits on the certificate: the validation CNAME from `aws acm describe-certificate` (`DomainValidationOptions[0].ResourceRecord`). It stays valid for renewals, so leave it in place.
2. After the deploy: `api.drive` CNAME → the stack's `DnsTarget` output.

```sh
netlify api createDnsRecord --data '{"zone_id":"<zone id>","body":{"type":"CNAME","hostname":"api.drive.clintonlangosch.com","value":"<DnsTarget>","ttl":300}}'
curl https://api.drive.clintonlangosch.com/health   # {"ok":true}
```

**3. GitHub `production` environment.** Once the repo is on GitHub (account ID and ARNs go in secrets, so they're masked in logs):

```sh
gh api -X PUT repos/roadlittledawn/app-clang-drive/environments/production
gh secret set AWS_DEPLOY_ROLE_ARN   --env production --body "<DeployRoleArn output>"
gh secret set AWS_CFN_EXEC_ROLE_ARN --env production --body "<CloudFormationExecutionRoleArn output>"
gh secret set AWS_ACCOUNT_ID        --env production --body "$(aws sts get-caller-identity --profile admin --query Account --output text)"
gh variable set AWS_REGION      --env production --body us-west-2
gh variable set API_DOMAIN_NAME --env production --body api.drive.clintonlangosch.com
# HOSTED_ZONE_ID only if the domain's DNS ever moves to Route 53.
```

After that, every push to `main` that touches `api/` or `infra/` deploys (`.github/workflows/deploy-api.yml`), or run it by hand with `gh workflow run deploy-api.yml`.

## Database (MongoDB Atlas)

- Project **Clang Drive**, free cluster `clang-drive` on AWS `US_WEST_2` (same region as the Lambdas).
- Database user `clang-drive-api`: `readWrite` on the `clang-drive` database only.
- Network access `0.0.0.0/0`: Lambda has no fixed egress IP and the free tier has no private
  endpoints. Access is gated by the user's password and TLS.
- The connection string lives in SSM as a SecureString, `/clang-drive/mongodb-uri` (us-west-2).
  The API reads it once per cold start; the stack never sees it. To rotate it, see
  [operations.md](../docs/operations.md#secrets-and-keys).

`GET /health` pings the database and does a HEAD on the files bucket; it returns 503 if either fails.

## Files bucket

`clang-drive-files-<account id>`, created by the stack with `DeletionPolicy: Retain`: deleting the
stack leaves the files in place. Block Public Access, SSE-S3, versioning (old versions kept 7 days),
Intelligent-Tiering for `drives/`, CORS for the web origin only.

## Rollback

See [operations.md](../docs/operations.md#rollback).

## Janitor

`clang-drive-janitor` runs daily at 11:00 UTC (EventBridge Scheduler `clang-drive-janitor-daily`). It purges trash older than 30 days and shared drives deleted more than 30 days ago, removes uploads unfinished after 24 hours, queues up to 2,000 files a day that missed processing (see below), and on Sundays recomputes each drive's `bytesUsed`. It logs one `janitor finished` line with the counts, and fails the invocation when any piece failed (the next run retries it).

To run it by hand (dry run first): [operations.md](../docs/operations.md#janitor).

## Processing

Each finished upload sends `{ itemId }` to the `clang-drive-processing` SQS queue. `clang-drive-processor` (3 GB, 15 minutes, two at a time) pulls the text out of plain-text files, PDFs with a text layer, and Word, PowerPoint, Excel and OpenDocument files for search (the first 100 KB on the item, the full text at `derived/text/<id>.txt`), and makes two webp thumbnails of images (`derived/thumbs/`). Video, audio, HEIC and archives are skipped. It logs one `processed` line per file.

- A passing error puts the file back in the queue. On the third delivery, or when the file can't be read, the file is marked failed with a reason, and an editor can choose **Try again** in the details panel.
- Messages that still fail land in `clang-drive-processing-dlq` (kept 14 days). The janitor queues files that are stuck or were never processed, including those uploaded before processing existed.
- The processor bundle includes `sharp`'s Linux arm64 binaries, installed by `npm run build -w api` whatever machine builds it.

### AI step

With the AI step on, the processor sends each file to Claude Haiku 5.5. Images and scanned PDFs are read for their text (OCR, in runs of up to 20 pages, at most 200 pages), and every file with text gets a suggested description and tags, marked as AI. Descriptions and tags you set yourself are never replaced.

- **Turn it on or off, or rotate the key:** [operations.md](../docs/operations.md#processing-and-the-ai-step).
- **Limits:** at most 10 Claude calls a file, and `AiMonthlyCallLimit` calls a month in all (default 3,000; counted in the `counters` collection as `ai-calls-YYYY-MM`). At Haiku 5.5's published prices a call costs well under a cent; a 20-page scan is the most expensive.
- Each file's `processing.ai` records what happened: `done`, `off`, `limit`, `failed` or `none`.
- The live test calls Claude for real: `CLAUDE_LIVE_TEST=1 npx vitest run src/processor/ai.live.test.ts` in `api/`, signed in with `ant auth login` or with `ANTHROPIC_API_KEY` set.

## Alerts

Alarms email `AlertEmail` through the `clang-drive-alerts` SNS topic. Set the parameter in `samconfig.local.toml` for local deploys and as the `ALERT_EMAIL` secret for CI; the CI deploy stops if the secret is missing. After the first deploy, click the confirmation link AWS emails you.

What each alarm means, and how to change, pause, add or test them: [`docs/operations.md`](../docs/operations.md#alarms-and-the-budget-alert).
