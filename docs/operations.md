# Operations

How to run and change Clang Drive in production. How it works is in [architecture.md](architecture.md). One-time AWS setup and what the stack holds are in [`infra/README.md`](../infra/README.md). Choices to look at again later are in [decisions-to-revisit.md](decisions-to-revisit.md).

AWS commands use the `admin` profile in us-west-2. Add `--profile admin --region us-west-2`, or export `AWS_PROFILE=admin AWS_REGION=us-west-2` first, as the examples below assume.

Steps marked **(untried)** haven't been run yet. Check them the first time you use them.

## Where things are

| What | Where |
|---|---|
| Web app | `drive.clintonlangosch.com`, Netlify site `clang-drive` (package path `web`, config `web/netlify.toml`) |
| API | `api.drive.clintonlangosch.com` (`/graphql`, `/health`, `/public/*`), CloudFormation stack `clang-drive` |
| Lambdas and their logs | `clang-drive-api`, `clang-drive-processor` and `clang-drive-janitor`, logging to `/aws/lambda/<name>` (kept 30 days) |
| Queues | `clang-drive-processing` and `clang-drive-processing-dlq` |
| Files | S3 `clang-drive-files-<account id>` |
| Database | Atlas project "Clang Drive", cluster `clang-drive` (Free, AWS `US_WEST_2`), database `clang-drive` |
| Secrets | SSM `/clang-drive/mongodb-uri` and `/clang-drive/anthropic-api-key`, both SecureString |
| Sign-in | clang-auth at `auth.clintonlangosch.com`, app slug `drive` |

`curl https://api.drive.clintonlangosch.com/health` returns `{"ok":true}` when the API can reach the database and the bucket, and 503 when it can't.

## Deploys

### Web

Netlify builds `main` through its Git integration, and only `main` goes live. Pull requests into `develop` or `main` get Deploy Previews (`deploy-preview-<PR>--clang-drive.netlify.app`), and `develop` gets a branch deploy (`develop--clang-drive.netlify.app`). Previews and branch deploys call the production API, so expect sign-in to work only on `drive.clintonlangosch.com`.

#### Netlify settings

None of these live in the repo, and `netlify.toml` can't hold them. They're set on the `clang-drive` site, in the Netlify UI or through the API with the `netlify` CLI:

| Setting | Value | In the Netlify UI |
|---|---|---|
| Production branch | `main` | Project configuration → Build & deploy → Continuous deployment → Branches and deploy contexts |
| Branch deploys | `main` and `develop`. With only `main`, PRs into `develop` got no previews. | Same page |
| Build | base `web` (package path), command `npm run build`, publish `.next` | Project configuration → Build & deploy → Continuous deployment → Build settings |
| Deploy notifications | GitHub commit checks, and pull request comments with the preview link (deploy started, succeeded, failed) | Project configuration → Notifications → Emails and webhooks → Deploy notifications |

The PR comments weren't on when the site was created, though Netlify normally adds them to new GitHub-linked sites. They were added on 2026-12-24.

To read the settings back from the command line:

    netlify api getSite --data '{"site_id":"1707b906-efcb-4de2-9c3e-47caea72cb24"}' \
      | jq '.build_settings | {repo_branch, allowed_branches, package_path, cmd, dir}'
    netlify api listHooksBySiteId --data '{"site_id":"1707b906-efcb-4de2-9c3e-47caea72cb24"}' | jq '.[] | {type, event}'

To change the production branch or the branch deploys, send the whole `repo` object; `build_settings.repo_branch` alone is silently ignored:

    netlify api updateSite --data '{"site_id":"1707b906-efcb-4de2-9c3e-47caea72cb24","body":{"repo":{"provider":"github","repo_path":"roadlittledawn/app-clang-drive","repo_branch":"main","installation_id":7991794,"cmd":"npm run build","dir":".next","base_rel_dir":true,"package_path":"web","allowed_branches":["main","develop"]}}}'

Then check with `getSite` above that the build command, publish folder and package path are unchanged.

To add a PR comment notification (types: `github_app_review_comment` for comments, `github_app_checks` for checks):

    netlify api createHookBySiteId --data '{"site_id":"1707b906-efcb-4de2-9c3e-47caea72cb24","body":{"type":"github_app_review_comment","event":"deploy_created","data":{}}}'

Check that a deploy finished:

    netlify api listSiteDeploys --data '{"site_id":"1707b906-efcb-4de2-9c3e-47caea72cb24","per_page":1}'

Look for `"state": "ready"` and the commit you expect.

### API

- **CI:** a push to `main` that touches `api/` or `infra/` runs `.github/workflows/deploy-api.yml`. It builds, runs `sam deploy` through the GitHub OIDC role, then checks `/health` and `/graphql`. Run it by hand with `gh workflow run deploy-api.yml`. If it fails at "configure-aws-credentials", the GitHub sign-in to AWS is broken, not the code: see step 1 of [infra/README.md](../infra/README.md) for what each error means. Changes to `infra/github-deploy.yaml` aren't deployed by CI; apply them by hand with the command there.
- **By hand:** this is how v1 was deployed. It needs `samconfig.local.toml` (gitignored, see `infra/README.md`):

  ```sh
  EXEC=$(aws cloudformation describe-stacks --stack-name clang-drive-github-deploy \
    --query "Stacks[0].Outputs[?OutputKey=='CloudFormationExecutionRoleArn'].OutputValue" --output text)
  npm run build -w api
  sam deploy --config-file samconfig.local.toml --role-arn "$EXEC" --no-confirm-changeset
  curl https://api.drive.clintonlangosch.com/health
  ```

**Order:** when a web change uses new API fields, deploy the API first. The old web app keeps working against the new API, because schema changes are additive.

### Rollback

- **Web (untried):** in the Netlify UI, open Deploys, pick the last good deploy, and choose **Publish deploy**. Pushes after that go live again, so revert the bad commit too.
- **API, fast (untried):** point the `live` alias back at the version before. Every deploy publishes a new version.

  ```sh
  aws lambda list-versions-by-function --function-name clang-drive-api --query 'Versions[-3:].[Version,LastModified]'
  aws lambda update-alias --function-name clang-drive-api --name live --function-version <previous>
  ```

  The next deploy moves the alias forward again. The processor and janitor have no alias: roll them back by redeploying.
- **API, normal:** revert the commit on `main` and let CI deploy it, or deploy by hand from the reverted tree.
- **Data:** v1's schema changes are additive, so a rollback doesn't need a data change. Deleted files stay in S3 as old versions for 7 days. Restore one with `aws s3api list-object-versions --bucket <bucket> --prefix drives/<driveId>/<itemId>`, then copy the version back **(untried)**.

## Family access

1. Give the person a grant for the `drive` app in clang-auth (the clang-auth admin tool). Without one, they land on the "ask for access" page.
2. Add them to shared drives, or share with them, by email. That works before they've signed in: the membership or share waits for their first sign-in.
3. Making someone an app admin (`admin` role in the grant) only lets them make existing members of a shared drive managers. It gives no access to files.

## Secrets and keys

| Secret | Where | To rotate |
|---|---|---|
| Mongo connection string | SSM `/clang-drive/mongodb-uri` | Change the `clang-drive-api` user's password in Atlas, then save the new string (below). The api reads it once per cold start, and the processor and janitor do the same, so redeploy to pick it up at once. **(untried)** |
| Claude API key | SSM `/clang-drive/anthropic-api-key` | Make a new key in the Claude Console, save it (below), check a new upload gets an AI description, then delete the old key. The processor rereads it within 10 minutes. Done once, December 2026. |
| MCP server key | `mcp-server/.env` (`CLANG_AUTH_API_KEY`) | Make a new key at `auth.clintonlangosch.com/keys?app=drive`, put it in `.env`, reconnect with `/mcp`, then revoke the old one there. **(untried)** |
| clang-auth signing keys | clang-auth | Rotated in clang-auth. The API fetches its JWKS and refetches for an unknown key id, so nothing changes here. **(untried)** |
| GitHub deploy secrets | `production` environment | ARNs and the account ID only, no keys. They change only if `clang-drive-github-deploy` is recreated: `gh secret set … --env production`. |

To save a secret without it showing on screen, in shell history or in the process list:

```sh
read -rs VALUE && printf %s "$VALUE" | aws ssm put-parameter --overwrite --type SecureString \
  --name /clang-drive/anthropic-api-key --value file:///dev/stdin; unset VALUE
```

Use the same command with `/clang-drive/mongodb-uri` for the database.

## Processing and the AI step

- **A file failed:** its details panel says why. An editor can choose **Try again**. This also works when only the AI step failed on a finished file.
- **Something is stuck:** the janitor's daily run queues files that are pending, stuck in a run, or never processed, up to 2,000 a day.
- **Dead-letter queue** (after the `clang-drive-processing-dlq` alarm): read the processor's log for the cause and fix it, then move the messages back **(untried)**:

  ```sh
  DLQ=$(aws sqs get-queue-url --queue-name clang-drive-processing-dlq --query QueueUrl --output text)
  aws sqs get-queue-attributes --queue-url "$DLQ" --attribute-names ApproximateNumberOfMessages QueueArn
  aws sqs start-message-move-task --source-arn <QueueArn>   # back to clang-drive-processing
  ```

  The files are already marked failed, so **Try again** in the app does the same, one file at a time. Messages stay in the dead-letter queue for 14 days.
- **AI on and off:** to turn it off, deploy with `AiEnrichment=off` in `parameter_overrides`, or delete the key parameter **(untried)**. Text extraction and thumbnails keep running. To turn it on, save the key (above). It's on by default.
- **Monthly limit:** `AiMonthlyCallLimit` (3,000) Claude calls a month. Past it, files finish with `processing.ai: limit` and get no AI suggestions. Raise it with a deploy. Files that hit the limit aren't queued again on their own: use **Try again**, or a one-off script.
- **Logs:** one `processed` line per file (`aws logs tail /aws/lambda/clang-drive-processor --since 1h`).

## Janitor

`clang-drive-janitor` runs daily at 11:00 UTC. It purges trash and deleted shared drives after 30 days, removes uploads unfinished after 24 hours, queues files that missed processing, and on Sundays recomputes each drive's `bytesUsed`. It logs one `janitor finished` line with counts and errors. If any piece failed, the invocation fails and the `clang-drive-janitor-errors` alarm fires. The next run retries.

Run it by hand, with a dry run (counts only) first:

```sh
aws lambda invoke --function-name clang-drive-janitor --cli-binary-format raw-in-base64-out \
  --payload '{"dryRun":true,"reconcile":true}' /dev/stdout
aws logs tail /aws/lambda/clang-drive-janitor --since 10m | grep "janitor finished"
```

Leave out `dryRun` to do the work. `reconcile` forces the `bytesUsed` recompute on any day. The dry run was checked on 2026-12-23.

## One-off data scripts

For a fix to production data, such as requeueing files or repairing a field, write a throwaway script. Don't edit the database by hand.

1. Write it as `api/scripts/<what>.tmp.ts`. Read the connection string with `ssmSecret("/clang-drive/mongodb-uri", "us-west-2")()` from `api/src/secrets.ts`, and use `client.db("clang-drive")`. Reuse the repositories in `api/src` rather than raw queries where you can.
2. Give it a dry run that prints what it would change, and run that first.
3. Run it: `AWS_PROFILE=admin AWS_REGION=us-west-2 npx tsx api/scripts/<what>.tmp.ts`.
4. Delete the script. Don't commit it.

To requeue a file, set its `processing.status` to `pending` and send `{"itemId":"<id>"}` to the queue (`aws sqs get-queue-url --queue-name clang-drive-processing`). This was used in December 2026.

## Search index

The index is defined in `api/src/search/index-definition.ts`. After changing it, apply it to production:

    AWS_PROFILE=admin npm run search-index -w api

Atlas rebuilds the index in the background, and search keeps answering from the old one until it's done.

## Performance check (N4)

    AWS_PROFILE=admin npx tsx api/scripts/perf.ts seed --dry-run
    AWS_PROFILE=admin npx tsx api/scripts/perf.ts seed
    AWS_PROFILE=admin npx tsx api/scripts/perf.ts measure
    AWS_PROFILE=admin npx tsx api/scripts/perf.ts remove     # always

The script seeds a "Perf test" drive with 100k items for the owner of the MCP server's key, then measures p50 and p95 for listings, Recent and search through the deployed API. The target is p95 under 1 s. Last run in December 2026, during task 32.

## Atlas tier, storage and backups

- **Free tier:** 512 MB of storage and 3 search indexes (we use one). The 100 KB cap on `extractedText` keeps items small, and full text lives in S3. Check the size in the Atlas UI (cluster → Metrics, or Data Explorer) or with `db.stats()`. **Move to Flex at about 400 MB.** That's an in-place tier change in the Atlas UI that keeps the connection string **(untried)**.
- **Network access** is `0.0.0.0/0`, because Lambda has no fixed IP and the Free tier has no private endpoints. Access depends on the database user's password and TLS. If the tier ever allows private networking, revisit this.
- **Backups:** the Free tier has no Atlas backups. File bytes are protected by S3 versioning (7 days) and the 30-day trash. **Not confirmed:** whether `service-mongo-backups` covers the `clang-drive` database. The design assumed it would. Check before running any risky migration, and take a `mongodump` if it doesn't.

## Alarms and the budget alert

The alarms live in the `clang-drive` CloudFormation stack (`infra/template.yaml`, under the "Monitoring" comment) and email you through the `clang-drive-alerts` SNS topic.

| Alarm | Fires when | What to do |
|---|---|---|
| `clang-drive-processing-dlq` | A file failed processing three times and is waiting in the dead-letter queue | Read the processor's log (`/aws/lambda/clang-drive-processor`) for the file's error. The file shows as failed in the app. Fix the cause if it's a bug, then redrive the queue or use **Try again** ([Processing](#processing-and-the-ai-step)). |
| `clang-drive-api-5xx` | Over 5% of API requests got a server error in 10 minutes (at least 20 requests) | Check `/health`. A 503 means Mongo or S3 can't be reached: look at Atlas status and the connection-string parameter. Otherwise read the api log for the error. If a deploy caused it, roll back the alias ([Rollback](#rollback)). |
| `clang-drive-janitor-errors` | The daily janitor failed | Find its `janitor finished` line, which lists what failed under `errors`. The next run retries. If the same item fails every day, fix it with a one-off script. |
| `clang-drive-processor-throttles` | The processor was throttled every 5 minutes for an hour | Usually a big upload draining two files at a time, by design. Check the queue's oldest message age. Files become searchable later but nothing is lost. Raise `ReservedConcurrentExecutions` only if the wait matters, and watch AI costs if you do. |

The `clang-drive-monthly` budget emails when the AWS account's spend this month passes `MonthlyBudgetUsd` ($10 by default), or is forecast to. It counts the whole account, not only this stack. If it fires, look at Cost Explorer by service: S3 storage is expected to grow with files, and a spike elsewhere is worth a look.

### Changing an alarm

Change alarms in `infra/template.yaml` and deploy. Edits made in the AWS console are overwritten by the next deploy.

1. Edit the alarm's block:
   - `Threshold`: the limit (for example `5` on `Api5xxAlarm` is 5%).
   - `Period`: seconds per data point. `EvaluationPeriods` and `DatapointsToAlarm`: how many data points in a row must breach (the throttle alarm uses 12 × 5 minutes, one hour).
   - `AlarmActions`: email when it fires. `OKActions`: email when it clears; remove the line to stop "OK" emails.
2. Check it: `sam validate --lint -t infra/template.yaml`.
3. Deploy ([API](#api)).

### Adding an alarm

Copy one of the blocks and give it a new resource name. Its `AlarmName` must start with `clang-drive-`: the CI deploy role can only create alarms with that prefix.

### Pausing alarm emails

To pause the emails without deleting anything, for example during a noisy migration: the change takes effect at once, and deploys don't undo it. **(untried)**

    aws cloudwatch disable-alarm-actions --alarm-names clang-drive-api-5xx
    aws cloudwatch enable-alarm-actions  --alarm-names clang-drive-api-5xx

### Changing the budget amount

Add `MonthlyBudgetUsd=<amount>` to `parameter_overrides` in `samconfig.local.toml`. For CI deploys, also add it to the `overrides` line in `.github/workflows/deploy-api.yml`. Then deploy.

### Changing where alerts go

1. Update `AlertEmail` in `samconfig.local.toml` and the GitHub secret: `gh secret set ALERT_EMAIL` (a repository secret).
2. Deploy. The new address gets a "Subscription Confirmation" email: click its link, or alarms can't reach it. The old subscription is removed.

The CI deploy stops if `ALERT_EMAIL` is missing, so it can't drop the emails by accident.

### Testing the email

Set an alarm to ALARM by hand. You get an ALARM email, then an OK email when it goes back to its real state at the next evaluation (about 5 minutes). Done in December 2026.

    aws cloudwatch set-alarm-state --alarm-name clang-drive-processing-dlq \
      --state-value ALARM --state-reason "Testing the alert email"
