# Operations

How to run and change Clang Drive in production. One-time AWS setup is in [`infra/README.md`](../infra/README.md). Choices to look at again later are in [`decisions-to-revisit.md`](decisions-to-revisit.md).

> This page is started; task 36a in the plan fills in the rest (deploys, secrets, data scripts, incidents).

## Alarms and the budget alert

The alarms live in the `clang-drive` CloudFormation stack (`infra/template.yaml`, under the "Monitoring" comment) and email you through the `clang-drive-alerts` SNS topic.

| Alarm | Fires when | First thing to check |
|---|---|---|
| `clang-drive-processing-dlq` | A file failed processing three times and is waiting in the dead-letter queue | The processor's log (`/aws/lambda/clang-drive-processor`); the file shows as failed in the app |
| `clang-drive-api-5xx` | Over 5% of API requests got a server error in 10 minutes (at least 20 requests) | The api log (`/aws/lambda/clang-drive-api`) and `/health` |
| `clang-drive-janitor-errors` | The daily janitor failed | Its `janitor finished` log line, which lists what failed |
| `clang-drive-processor-throttles` | The processor was throttled every 5 minutes for an hour | The processing queue's oldest message age; files take longer to become searchable |

The `clang-drive-monthly` budget emails when the AWS account's spend this month passes `MonthlyBudgetUsd` ($10 by default), or is forecast to. It counts the whole account, not only this stack.

### Changing an alarm

Change alarms in `infra/template.yaml` and deploy. Edits made in the AWS console are overwritten by the next deploy.

1. Edit the alarm's block:
   - `Threshold`: the limit (for example `5` on `Api5xxAlarm` is 5%).
   - `Period`: seconds per data point. `EvaluationPeriods` and `DatapointsToAlarm`: how many data points in a row must breach (the throttle alarm uses 12 × 5 minutes, one hour).
   - `AlarmActions`: email when it fires. `OKActions`: email when it clears; remove the line to stop "OK" emails.
2. Check it: `sam validate --lint -t infra/template.yaml`.
3. Deploy: merge to `main` (CI deploys the API stack), or run the manual `sam deploy` from `infra/README.md`.

### Adding an alarm

Copy one of the blocks and give it a new resource name. Its `AlarmName` must start with `clang-drive-`: the CI deploy role can only create alarms with that prefix.

### Pausing alarm emails

Without deleting anything, for example during a noisy migration. It takes effect at once, and deploys don't undo it:

    aws cloudwatch disable-alarm-actions --region us-west-2 --alarm-names clang-drive-api-5xx
    aws cloudwatch enable-alarm-actions  --region us-west-2 --alarm-names clang-drive-api-5xx

### Changing the budget amount

Add `MonthlyBudgetUsd=<amount>` to `parameter_overrides` in `samconfig.local.toml`. For CI deploys, also add it to the `overrides` line in `.github/workflows/deploy-api.yml`. Then deploy.

### Changing where alerts go

1. Update `AlertEmail` in `samconfig.local.toml` and the GitHub secret: `gh secret set ALERT_EMAIL`.
2. Deploy. The new address gets a "Subscription Confirmation" email: click its link, or alarms can't reach it. The old subscription is removed.

The CI deploy stops if `ALERT_EMAIL` is missing, so it can't drop the emails by accident.

### Testing the email

Set an alarm to ALARM by hand. You get an ALARM email, then an OK email when it goes back to its real state at the next evaluation (about 5 minutes):

    aws cloudwatch set-alarm-state --region us-west-2 --alarm-name clang-drive-processing-dlq \
      --state-value ALARM --state-reason "Testing the alert email"
