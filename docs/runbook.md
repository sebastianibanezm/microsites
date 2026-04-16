# Microsite Agent — Production Runbook

**System:** AWS-hosted pipeline that generates custom Contentful microsites from a Slack DM flow.
**Owner:** Growth Engineering
**Last updated:** 2026-04-16

---

## 1. On-Call Contacts

| Role | Name | Slack |
|------|------|-------|
| Growth Eng Lead | TBD | @tbd |
| On-Call Engineer | TBD | @tbd |
| Contentful Admin | TBD | @tbd |

---

## 2. System Overview

```
Slack DM → API Gateway → Webhook Lambda → SQS FIFO → SFN Trigger Lambda → Step Functions
                                                                                 ↓
                                                              1. IntelligencePipeline (parallel)
                                                                 - AccountPlanAnalysis
                                                                 - WebResearchAndSamsaraGPT
                                                              2. CompanyReport
                                                              3. AssetResolution (parallel)
                                                                 - TeamResolution (WAIT_FOR_TASK_TOKEN)
                                                                 - HeroImage, ExecQuote, CustomerQuote
                                                                 - CaseStudies, LogoCompositing
                                                              4. CopyGeneration
                                                              5. ImageSelection
                                                              6. JSONAssembly (BuildTrigger)
                                                              7. NotifyUser → Slack DM
```

**Key resources:**
- DynamoDB table: `microsite-sessions`
- S3 bucket: `microsite-uploads-{env}`
- SQS: `microsite-jobs.fifo` / DLQ: `microsite-jobs-dlq.fifo`
- CloudWatch Alarm: `microsite-pipeline-dlq-messages` → SNS `microsite-growth-alerts` → email
- Secrets Manager: see [Section 6](#6-rotating-secrets)

---

## 3. Common Alerts

### DLQ Alarm Fires (`microsite-pipeline-dlq-messages`)

1. Open SQS in AWS Console → find `microsite-jobs-dlq.fifo`
2. Click **Send and receive messages** → **Poll for messages** to inspect the failed message body
3. Note the `job_id` and `slack_user_id` from the message
4. Open Step Functions → search executions by name (usually `{job_id}`)
5. Find the failed state and click into it to see the error/cause
6. Open CloudWatch Logs → log group `/aws/lambda/microsite-pipeline-{failing-state}` → filter by `job_id`
7. Fix root cause (see common causes below), then either:
   - **Retry:** re-enqueue the SQS message (see [Section 5](#5-re-running-a-failed-pipeline))
   - **Purge:** if the job is unrecoverable, delete the message from the DLQ

**Common DLQ causes:**
- Lambda timeout → increase timeout in CDK or optimize the Lambda
- SFN trigger Lambda failed before execution started → check `microsite-pipeline-sfn-trigger` logs

---

### Step Functions Execution FAILED

1. AWS Console → Step Functions → State Machines → `microsite-pipeline`
2. Click **Executions** tab → filter by status **FAILED**
3. Click the execution → inspect the **Graph inspector** to find the failing state
4. Click the failing state → **Exception** tab shows error + cause

**Common causes:**

| Cause | Signal | Fix |
|-------|--------|-----|
| Lambda timeout | `States.TaskFailed` + timeout error | Increase Lambda timeout in CDK, redeploy |
| Expired API key | 401/403 in Lambda logs | Rotate the relevant secret (see [Section 6](#6-rotating-secrets)) |
| Contentful quota exceeded | 429 in Lambda logs | Check Contentful dashboard, wait or upgrade plan |
| TeamResolution stuck | Execution paused at `WAIT_FOR_TASK_TOKEN` | Check if Slack user responded; manually send task token if needed |
| Build API timeout | `build_job_id` present in DynamoDB | Verify staging URL manually; see [Section 3 — Build API Timeout](#build-api-timeout) |

---

### Build API Timeout

1. Look up session in DynamoDB (see [Section 4](#4-checking-a-session))
2. If `build_job_id` is present, the build may have completed despite the timeout
3. Check staging URL pattern: `https://staging.samsara.com/microsites/{build_job_id}` (confirm URL format with Growth Eng Lead)
4. If the microsite is live, manually notify the user via Slack
5. If not live, retry (see [Section 5](#5-re-running-a-failed-pipeline))

---

## 4. Checking a Session

**DynamoDB table:** `microsite-sessions`
**Key schema:** `PK = USER#{userId}`, `SK = SESSION#{jobId}`

### AWS Console

1. DynamoDB → Tables → `microsite-sessions` → **Explore table items**
2. Query: Partition key = `USER#{slackUserId}`, Sort key begins with `SESSION#{jobId}`

### AWS CLI

```bash
aws dynamodb get-item \
  --table-name microsite-sessions \
  --key '{
    "PK": {"S": "USER#{slackUserId}"},
    "SK": {"S": "SESSION#{jobId}"}
  }'
```

### Key fields to inspect

| Field | Meaning |
|-------|---------|
| `status` | Current session status (`pending`, `running`, `complete`, `failed`) |
| `step` | Last pipeline step reached |
| `build_job_id` | ID returned by Samsara Build API — present if build was triggered |
| `task_token` | Step Functions task token for `WAIT_FOR_TASK_TOKEN` states (TeamResolution) |
| `slack_user_id` | Slack user who initiated the job |
| `job_id` | Unique job identifier (matches SQS message and SFN execution name) |

---

## 5. Re-running a Failed Pipeline

> Use this when a pipeline failed partway through and needs a clean retry.

1. **Find the session** in DynamoDB using the pattern above
2. **Clear the status** — update `status` to `pending` and clear `step`:

```bash
aws dynamodb update-item \
  --table-name microsite-sessions \
  --key '{
    "PK": {"S": "USER#{slackUserId}"},
    "SK": {"S": "SESSION#{jobId}"}
  }' \
  --update-expression "SET #s = :pending REMOVE step" \
  --expression-attribute-names '{"#s": "status"}' \
  --expression-attribute-values '{":pending": {"S": "pending"}}'
```

3. **Re-enqueue the SQS message** with the same `job_id` (use the original message body from the DLQ, or construct a new one):

```bash
aws sqs send-message \
  --queue-url https://sqs.{region}.amazonaws.com/{account}/microsite-jobs.fifo \
  --message-body '{"job_id": "{jobId}", "slack_user_id": "{userId}"}' \
  --message-group-id "{userId}" \
  --message-deduplication-id "{jobId}-retry-$(date +%s)"
```

4. Monitor the new Step Functions execution for that `job_id`

**Note:** If `build_job_id` is already set, clear it before retrying to avoid orphaned builds.

---

## 6. Admin Operations

Managed via the `/microsite-admin` Slack slash command.

| Command | Effect |
|---------|--------|
| `/microsite-admin add @user` | Adds user to the Slack allowlist |
| `/microsite-admin remove @user` | Removes user from the allowlist |
| `/microsite-admin list` | Shows current allowlist |

The allowlist is stored in Secrets Manager under `microsite/admin-users`.

---

## 7. Rotating Secrets

All secrets are fetched at Lambda runtime — no redeploy required for secret value changes. However, if a secret ARN or name changes, update the CDK config and redeploy.

| Secret Name | Contains |
|-------------|----------|
| `microsite/slack` | Slack bot token, signing secret |
| `microsite/airtable` | Airtable API key and base ID |
| `microsite/contentful` | Contentful space ID, management token, environment |
| `microsite/samsara-build-api` | Samsara Build API key and endpoint |
| `microsite/admin-users` | JSON array of allowed Slack user IDs |

**Rotation steps:**
1. Generate new credentials in the respective service (Slack, Airtable, Contentful, etc.)
2. Update the secret value in AWS Secrets Manager (Console or CLI):

```bash
aws secretsmanager put-secret-value \
  --secret-id microsite/{secret-name} \
  --secret-string '{"key": "new-value", ...}'
```

3. Lambdas pick up the new value on next cold start; force a cold start by deploying a no-op change or updating a Lambda env var
4. Verify by triggering a test flow or checking CloudWatch logs for auth errors

---

## 8. CloudWatch Logs

**Log group pattern:** `/aws/lambda/microsite-pipeline-*`

**Log groups (one per Lambda):**
- `/aws/lambda/microsite-pipeline-webhook-handler`
- `/aws/lambda/microsite-pipeline-sfn-trigger`
- `/aws/lambda/microsite-pipeline-intelligence-pipeline`
- `/aws/lambda/microsite-pipeline-company-report`
- `/aws/lambda/microsite-pipeline-asset-resolution`
- `/aws/lambda/microsite-pipeline-copy-generation`
- `/aws/lambda/microsite-pipeline-image-selection`
- `/aws/lambda/microsite-pipeline-json-assembly`
- `/aws/lambda/microsite-pipeline-notify-user`

**Log format:** Newline-delimited JSON with fields: `job_id`, `slack_user_id`, `phase`, `level`, `message`, `timestamp`

### CloudWatch Logs Insights — Find all errors for a job

```
fields @timestamp, @logStream, level, phase, message
| filter job_id = "{jobId}"
| filter level = "ERROR"
| sort @timestamp asc
| limit 100
```

Run this against log group pattern `/aws/lambda/microsite-pipeline-*` (select all log groups matching the pattern in the Insights console).

### CloudWatch Logs Insights — Full trace for a job

```
fields @timestamp, phase, level, message
| filter job_id = "{jobId}"
| sort @timestamp asc
| limit 200
```

---

## 9. Deployment

> Run from repo root. `packages/shared/dist/` must exist before CDK synth.

```bash
# 1. Build shared types/utilities first (required by CDK)
cd packages/shared && npm run build

# 2. Synth to verify no CloudFormation errors
cd ../cdk && npx cdk synth

# 3. Deploy all stacks
npx cdk deploy --all
```

**Stack order** (CDK handles dependencies automatically, but for reference):
1. `DatabaseStack` — DynamoDB, S3, Secrets Manager
2. `MicrositeAgentStack` — API Gateway, SQS, Step Functions, all Lambdas

**Rollback:** CDK deployments via CloudFormation support automatic rollback on failure. For a manual rollback, redeploy the previous git commit.

**Post-deploy checks:**
- Hit the API Gateway health endpoint (if available) or send a test Slack DM
- Confirm no alarms firing in CloudWatch
- Check Step Functions console for any stuck executions from before the deploy
