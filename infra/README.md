# infra

AWS SAM templates for Clang Drive. Everything runs in **us-west-2**.

| File | What |
|---|---|
| `template.yaml` | The `clang-drive` stack: the api Lambda (arm64, Node 24) behind an HTTP API at `api.drive.clintonlangosch.com`, and its ACM certificate. Later tasks add the S3 bucket, processor, janitor and alarms. |
| `github-deploy.yaml` | One-time `clang-drive-github-deploy` stack: the OIDC role GitHub Actions assumes, and the CloudFormation execution role that changes the stack. |

## One-time setup

Run these with an admin profile (`--profile admin`).

**1. Deploy roles.** The account already has GitHub's OIDC provider (clang-auth created it), so this stack reuses it.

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
  The API reads it once per cold start; the stack never sees it. To rotate the password, change it
  in Atlas, then `aws ssm put-parameter --name /clang-drive/mongodb-uri --type SecureString
  --overwrite --value file://<file>` and redeploy (or wait for new containers).

`GET /health` pings the database and does a HEAD on the files bucket; it returns 503 if either fails.

## Files bucket

`clang-drive-files-<account id>`, created by the stack with `DeletionPolicy: Retain`: deleting the
stack leaves the files in place. Block Public Access, SSE-S3, versioning (old versions kept 7 days),
Intelligent-Tiering for `drives/`, CORS for the web origin only.

## Rollback

Revert the bad commit on `main` and let the workflow redeploy. For a faster fix, point the `live` alias of `clang-drive-api` at the previous version.
