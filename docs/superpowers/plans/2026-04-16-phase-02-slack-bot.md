# Phase 2: Slack Bot — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wire Lambda A to Slack with signature verification, allowlist check, session lifecycle management, and basic DM response; Lambda C reads from SQS and starts Step Functions executions (abandoning superseded sessions).

**Architecture:** Lambda A handles all inbound Slack events synchronously (ack in <1s). Long-running work is decoupled via SQS FIFO → Lambda C → Step Functions. DynamoDB holds session state. Shared library in `packages/shared` provides Slack client, DynamoDB client, and type definitions.

**Tech Stack:** @slack/bolt (Node.js), @aws-sdk/client-dynamodb, @aws-sdk/client-sqs, @aws-sdk/client-sfn, @aws-sdk/client-secrets-manager, Jest + @slack/bolt/testing, aws-sdk-client-mock

---

## Prerequisites

Phase 1 (CDK Infrastructure) must be complete. Verify:

```bash
aws cloudformation describe-stacks --stack-name MicrositeAgentStack --query 'Stacks[0].StackStatus'
# Expected: "CREATE_COMPLETE" or "UPDATE_COMPLETE"
```

All of the following must exist:
- Lambda A stub: `microsite-webhook-handler`
- Lambda C stub: `microsite-sfn-trigger`
- SQS FIFO queue: `microsite-jobs.fifo`
- DynamoDB table: `microsite-sessions`
- DynamoDB table: `microsite-allowlist`
- Secrets Manager secret: `microsite/slack` (with keys: `bot_token`, `signing_secret`)
- API Gateway endpoint wired to Lambda A

---

## File Map

```
packages/
  shared/
    src/
      types.ts                  ← MODIFY: Session type, JobStatus enum, SlackEvent types
      dynamodb-client.ts        ← CREATE: getSession, putSession, updateSession, getFromAllowlist
      slack-client.ts           ← CREATE: sendDM, sendProgressUpdate
      secrets.ts                ← CREATE: Secrets Manager cache
  lambdas/
    webhook-handler/
      src/
        index.ts                ← MODIFY: main handler entry point
        slack-auth.ts           ← CREATE: HMAC-SHA256 signature verification
        session.ts              ← CREATE: session CRUD, abandon old sessions
        allowlist.ts            ← CREATE: DynamoDB allowlist check
        enqueue.ts              ← CREATE: SQS FIFO enqueue
      tests/
        slack-auth.test.ts      ← CREATE
        session.test.ts         ← CREATE
        allowlist.test.ts       ← CREATE
        enqueue.test.ts         ← CREATE
        index.test.ts           ← CREATE (integration)
    sfn-trigger/
      src/
        index.ts                ← MODIFY: SQS → Step Functions trigger
        session-guard.ts        ← CREATE: check session status before SFN start
      tests/
        session-guard.test.ts   ← CREATE
        index.test.ts           ← CREATE
```

---

## Task 1 — Shared types

**Files:** `packages/shared/src/types.ts`

- [ ] Add `JobStatus` enum:

```typescript
export enum JobStatus {
  Active = 'active',
  Running = 'running',
  Abandoned = 'abandoned',
  Completed = 'completed',
  Failed = 'failed',
}
```

- [ ] Add `Session` type matching the DynamoDB record shape from the spec:

```typescript
export interface Session {
  pk: string;              // "USER#<slack_user_id>"
  sk: string;              // "SESSION#<job_id>"
  job_id: string;
  status: JobStatus;
  step: string;            // e.g. "awaiting_account_name"
  slack_user_id: string;
  slack_channel_id: string;
  account_name?: string;
  s3_pdf_key?: string;
  s3_logo_key?: string;
  notes?: string;
  sfn_execution_arn?: string;
  task_token?: string;     // stored for waitForTaskToken resume
  build_job_id?: string;
  ttl: number;             // Unix epoch seconds, now + 86400
}
```

- [ ] Add `SlackEvent` union type:

```typescript
export interface SlackMessageEvent {
  type: 'message';
  user: string;
  text: string;
  channel: string;
  ts: string;
  channel_type: 'im' | 'channel' | 'group';
}

export interface SlackFileSharedEvent {
  type: 'file_shared';
  user_id: string;
  file_id: string;
  channel_id: string;
}

export type SlackEvent = SlackMessageEvent | SlackFileSharedEvent;
```

- [ ] Add `SQSJobMessage` type (written to and read from the FIFO queue):

```typescript
export interface SQSJobMessage {
  job_id: string;
  slack_user_id: string;
  slack_channel_id: string;
  event_type: 'message' | 'file_shared';
  event_ts: string;
}
```

---

## Task 2 — Shared DynamoDB client

**Files:** `packages/shared/src/dynamodb-client.ts`

- [ ] Install dependency (if not present): `@aws-sdk/client-dynamodb` and `@aws-sdk/util-dynamodb`

- [ ] Implement module-level singleton client:

```typescript
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  UpdateCommand,
  QueryCommand,
} from '@aws-sdk/lib-dynamodb';

const raw = new DynamoDBClient({});
export const ddb = DynamoDBDocumentClient.from(raw);
```

- [ ] Implement `getSession(userId: string, jobId: string): Promise<Session | null>` — calls `GetCommand` with pk=`USER#${userId}`, sk=`SESSION#${jobId}`.

- [ ] Implement `getActiveSession(userId: string): Promise<Session | null>` — queries with pk=`USER#${userId}`, filter `status = 'active'`.

- [ ] Implement `putSession(session: Session): Promise<void>` — calls `PutCommand`.

- [ ] Implement `updateSession(userId: string, jobId: string, fields: Partial<Session>): Promise<void>` — builds a dynamic `UpdateExpression` from the `fields` object; never overwrites `pk`/`sk`.

- [ ] Implement `getFromAllowlist(userId: string): Promise<boolean>` — `GetCommand` with pk=`ALLOWLIST#users`, sk=`USER#${userId}`; returns true if item exists.

- [ ] All functions throw on AWS SDK errors (never swallow).

**Tests:** `packages/lambdas/webhook-handler/tests/` (shared client tests can live here for now)

- [ ] Create `packages/shared/src/__tests__/dynamodb-client.test.ts`
- [ ] Use `aws-sdk-client-mock` to mock `DynamoDBClient`
- [ ] Test `getSession` — found and not-found cases
- [ ] Test `getActiveSession` — returns session when active, null when none
- [ ] Test `putSession` — verifies correct pk/sk construction
- [ ] Test `updateSession` — verifies UpdateExpression is well-formed
- [ ] Test `getFromAllowlist` — returns true/false correctly

---

## Task 3 — Shared Slack client

**Files:** `packages/shared/src/slack-client.ts`

- [ ] Install dependency: `@slack/web-api`

- [ ] Implement lazy singleton (token loaded from `secrets.ts`):

```typescript
import { WebClient } from '@slack/web-api';
import { getSecret } from './secrets';

let _client: WebClient | null = null;

async function getClient(): Promise<WebClient> {
  if (!_client) {
    const { bot_token } = await getSecret('microsite/slack');
    _client = new WebClient(bot_token);
  }
  return _client;
}
```

- [ ] Implement `sendDM(channelId: string, text: string): Promise<void>` — calls `chat.postMessage`.

- [ ] Implement `sendProgressUpdate(channelId: string, emoji: string, message: string): Promise<void>` — sends `${emoji} ${message}` as a DM. Used by downstream pipeline steps.

- [ ] Tests in `packages/shared/src/__tests__/slack-client.test.ts`:
  - [ ] Mock `WebClient` using jest.mock
  - [ ] Test `sendDM` calls `chat.postMessage` with correct args
  - [ ] Test `sendProgressUpdate` formats message correctly

---

## Task 4 — Shared secrets loader

**Files:** `packages/shared/src/secrets.ts`

- [ ] Install dependency: `@aws-sdk/client-secrets-manager`

- [ ] Implement module-level in-memory cache (survives Lambda warm starts, one load per cold start):

```typescript
import {
  SecretsManagerClient,
  GetSecretValueCommand,
} from '@aws-sdk/client-secrets-manager';

const client = new SecretsManagerClient({});
const cache = new Map<string, Record<string, string>>();

export async function getSecret(secretName: string): Promise<Record<string, string>> {
  if (cache.has(secretName)) return cache.get(secretName)!;
  const { SecretString } = await client.send(
    new GetSecretValueCommand({ SecretId: secretName })
  );
  if (!SecretString) throw new Error(`Secret ${secretName} has no string value`);
  const parsed = JSON.parse(SecretString) as Record<string, string>;
  cache.set(secretName, parsed);
  return parsed;
}
```

- [ ] Secret `microsite/slack` must contain keys: `bot_token`, `signing_secret`
- [ ] Never load secrets from `process.env` — all callers go through `getSecret()`
- [ ] No dedicated test file needed for secrets (tested implicitly via mocking in consumer tests)

---

## Task 5 — Slack signature verification

**Files:** `packages/lambdas/webhook-handler/src/slack-auth.ts`

- [ ] Use Node built-in `crypto` module — no additional dependency:

```typescript
import { createHmac, timingSafeEqual } from 'crypto';
import { getSecret } from '../../../shared/src/secrets';

const FIVE_MINUTES = 5 * 60;

export async function verifySlackSignature(
  headers: Record<string, string | undefined>,
  rawBody: string
): Promise<void> {
  const timestamp = headers['x-slack-request-timestamp'];
  const signature = headers['x-slack-signature'];

  if (!timestamp || !signature) {
    throw new Error('Missing Slack signature headers');
  }

  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - parseInt(timestamp, 10)) > FIVE_MINUTES) {
    throw new Error('Slack request timestamp too old — possible replay attack');
  }

  const { signing_secret } = await getSecret('microsite/slack');
  const baseString = `v0:${timestamp}:${rawBody}`;
  const expected = `v0=${createHmac('sha256', signing_secret).update(baseString).digest('hex')}`;

  const expectedBuf = Buffer.from(expected, 'utf8');
  const actualBuf = Buffer.from(signature, 'utf8');

  if (expectedBuf.length !== actualBuf.length || !timingSafeEqual(expectedBuf, actualBuf)) {
    throw new Error('Invalid Slack signature');
  }
}
```

- [ ] Use `timingSafeEqual` to prevent timing attacks
- [ ] Throw on any failure — caller is responsible for returning 401

**Tests:** `packages/lambdas/webhook-handler/tests/slack-auth.test.ts`

- [ ] Test valid signature passes
- [ ] Test invalid signature throws
- [ ] Test stale timestamp (>5 min old) throws
- [ ] Test missing headers throw
- [ ] Generate test signatures with the same HMAC logic (not hard-coded strings)

---

## Task 6 — Allowlist check

**Files:** `packages/lambdas/webhook-handler/src/allowlist.ts`

```typescript
import { getFromAllowlist } from '../../../shared/src/dynamodb-client';

export async function checkAllowlist(userId: string): Promise<void> {
  const allowed = await getFromAllowlist(userId);
  if (!allowed) {
    throw new Error(`User ${userId} is not on the allowlist`);
  }
}
```

**Tests:** `packages/lambdas/webhook-handler/tests/allowlist.test.ts`

- [ ] Mock `getFromAllowlist`
- [ ] Test allowed user passes without error
- [ ] Test unauthorized user throws with correct message

---

## Task 7 — Session management

**Files:** `packages/lambdas/webhook-handler/src/session.ts`

- [ ] Implement `findActiveSession(userId: string): Promise<Session | null>` — delegates to `getActiveSession`.

- [ ] Implement `abandonSession(session: Session, channelId: string): Promise<void>`:
  1. Call `updateSession(userId, jobId, { status: JobStatus.Abandoned })`
  2. Call `sendDM(channelId, "Starting a new request — your previous one has been cancelled.")`

- [ ] Implement `createSession(userId: string, channelId: string): Promise<Session>`:
  1. Generate `job_id = uuidv4()`
  2. Build session record with `status: active`, `step: awaiting_account_name`, `ttl = Math.floor(Date.now() / 1000) + 86400`
  3. Call `putSession(session)`
  4. Return session

- [ ] Implement `resolveSession(userId: string, channelId: string): Promise<Session>` — the main entry point called by Lambda A:
  1. Find existing active session
  2. If found: call `abandonSession`, then `createSession`
  3. If not found: call `createSession`
  4. Return the new session

- [ ] Install dependency: `uuid` and `@types/uuid`

**Tests:** `packages/lambdas/webhook-handler/tests/session.test.ts`

- [ ] Mock `getActiveSession`, `updateSession`, `putSession`, `sendDM`
- [ ] Test `resolveSession` with no prior session — creates new session
- [ ] Test `resolveSession` with existing active session — abandons old, creates new, sends DM
- [ ] Test `createSession` produces correct TTL (within 5 seconds of expected)
- [ ] Test `abandonSession` updates status and sends correct message

---

## Task 8 — SQS enqueue

**Files:** `packages/lambdas/webhook-handler/src/enqueue.ts`

- [ ] Install dependency: `@aws-sdk/client-sqs`

- [ ] Implement `enqueueJob(session: Session, eventType: 'message' | 'file_shared', eventTs: string): Promise<void>`:

```typescript
import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';
import { SQSJobMessage } from '../../../shared/src/types';

const sqs = new SQSClient({});
const QUEUE_URL = process.env.SQS_QUEUE_URL!; // set by CDK Lambda env

export async function enqueueJob(
  session: Session,
  eventType: 'message' | 'file_shared',
  eventTs: string
): Promise<void> {
  const body: SQSJobMessage = {
    job_id: session.job_id,
    slack_user_id: session.slack_user_id,
    slack_channel_id: session.slack_channel_id,
    event_type: eventType,
    event_ts: eventTs,
  };

  await sqs.send(new SendMessageCommand({
    QueueUrl: QUEUE_URL,
    MessageBody: JSON.stringify(body),
    MessageGroupId: session.job_id,           // one group per job — no HOL blocking
    MessageDeduplicationId: session.job_id,   // exactly-once within 5-minute dedup window
  }));
}
```

**Tests:** `packages/lambdas/webhook-handler/tests/enqueue.test.ts`

- [ ] Use `aws-sdk-client-mock` to mock `SQSClient`
- [ ] Test `MessageGroupId` equals `job_id`
- [ ] Test `MessageDeduplicationId` equals `job_id`
- [ ] Test `MessageBody` is valid JSON with correct fields
- [ ] Test SQS errors propagate (not swallowed)

---

## Task 9 — Lambda A: Webhook Handler (main entry point)

**Files:** `packages/lambdas/webhook-handler/src/index.ts`

Lambda A must respond to Slack in <1s. The flow:

```
1. Verify Slack signature               → 401 if invalid
2. Handle url_verification challenge    → return { challenge } immediately
3. Parse event body
4. Check allowlist                      → 200 + unauthorized message if not allowed
5. Route event:
   a. mid-pipeline reply (step starts with "awaiting_" AND sfn_execution_arn exists) → sendTaskSuccess
   b. new request                       → resolveSession → enqueueJob → ack
   c. file_shared                       → look up active session → store file metadata → ack
6. Return 200
```

- [ ] Implement handler:

```typescript
import { APIGatewayProxyHandler } from 'aws-lambda';
import { verifySlackSignature } from './slack-auth';
import { checkAllowlist } from './allowlist';
import { resolveSession, findActiveSession, updateSessionStep } from './session';
import { enqueueJob } from './enqueue';
import { sendDM } from '../../../shared/src/slack-client';
import { updateSession } from '../../../shared/src/dynamodb-client';
import { SFNClient, SendTaskSuccessCommand } from '@aws-sdk/client-sfn';

const sfn = new SFNClient({});

export const handler: APIGatewayProxyHandler = async (event) => {
  const headers = event.headers as Record<string, string | undefined>;
  const rawBody = event.body ?? '';

  // 1. Signature verification
  try {
    await verifySlackSignature(headers, rawBody);
  } catch {
    return { statusCode: 401, body: 'Unauthorized' };
  }

  const body = JSON.parse(rawBody);

  // 2. URL verification challenge (Slack sends this during app setup)
  if (body.type === 'url_verification') {
    return { statusCode: 200, body: JSON.stringify({ challenge: body.challenge }) };
  }

  const slackEvent = body.event;
  if (!slackEvent) return { statusCode: 200, body: 'OK' };

  const userId = slackEvent.user ?? slackEvent.user_id;
  const channelId = slackEvent.channel ?? slackEvent.channel_id;

  // 3. Allowlist check — respond 200 to Slack (so it doesn't retry) but DM the user
  try {
    await checkAllowlist(userId);
  } catch {
    await sendDM(
      channelId,
      "Sorry, you're not authorized to use this bot. Contact the Growth team to request access."
    );
    return { statusCode: 200, body: 'OK' };
  }

  // 4. Route by event type
  if (slackEvent.type === 'message' && slackEvent.channel_type === 'im') {
    const existingSession = await findActiveSession(userId);

    // 4a. Mid-pipeline reply (human-in-the-loop resume)
    if (
      existingSession &&
      existingSession.step?.startsWith('awaiting_') &&
      existingSession.sfn_execution_arn &&
      existingSession.task_token
    ) {
      await sfn.send(new SendTaskSuccessCommand({
        taskToken: existingSession.task_token,
        output: JSON.stringify({ reply: slackEvent.text }),
      }));
      // Clear task_token after use
      await updateSession(userId, existingSession.job_id, { task_token: undefined });
      return { statusCode: 200, body: 'OK' };
    }

    // 4b. New request
    const session = await resolveSession(userId, channelId);
    await enqueueJob(session, 'message', slackEvent.ts);
    await sendDM(channelId, 'Ready to build your microsite. What\'s the account name?');
  }

  if (slackEvent.type === 'file_shared') {
    const session = await findActiveSession(userId);
    if (session) {
      // Store file_id in session; actual download happens in pipeline Lambda
      await updateSession(userId, session.job_id, {
        [`file_${slackEvent.file_id}`]: slackEvent.file_id,
      } as any);
    }
  }

  return { statusCode: 200, body: 'OK' };
};
```

> Note: the mid-pipeline reply routing for specific steps (PDF upload, logo upload, exec sponsor) will be refined in Phase 4 when the Step Functions state machine is built. The `task_token` storage pattern is wired here but the step-specific branching (is this the PDF? the logo?) is Phase 4 scope.

**Tests:** `packages/lambdas/webhook-handler/tests/index.test.ts`

- [ ] Mock `verifySlackSignature`, `checkAllowlist`, `resolveSession`, `enqueueJob`, `sendDM`, `updateSession`, SFN client
- [ ] Test url_verification returns `{ challenge }` without hitting allowlist
- [ ] Test invalid signature returns 401
- [ ] Test unauthorized user receives DM and returns 200
- [ ] Test new message event: resolveSession called, job enqueued, greeting DM sent
- [ ] Test mid-pipeline reply: `SendTaskSuccessCommand` called with correct taskToken and reply text
- [ ] Test file_shared event: `updateSession` called with file_id
- [ ] Test unknown event types return 200 without side effects

---

## Task 10 — Lambda C: Session Guard

**Files:** `packages/lambdas/sfn-trigger/src/session-guard.ts`

```typescript
import { getSession } from '../../../shared/src/dynamodb-client';
import { JobStatus, Session } from '../../../shared/src/types';

export type GuardResult =
  | { proceed: true; session: Session }
  | { proceed: false; reason: 'abandoned' | 'not_found' };

export async function sessionGuard(
  userId: string,
  jobId: string
): Promise<GuardResult> {
  const session = await getSession(userId, jobId);
  if (!session) return { proceed: false, reason: 'not_found' };
  if (session.status === JobStatus.Abandoned) return { proceed: false, reason: 'abandoned' };
  return { proceed: true, session };
}
```

**Tests:** `packages/lambdas/sfn-trigger/tests/session-guard.test.ts`

- [ ] Mock `getSession`
- [ ] Test active session → `{ proceed: true, session }`
- [ ] Test abandoned session → `{ proceed: false, reason: 'abandoned' }`
- [ ] Test missing session → `{ proceed: false, reason: 'not_found' }`

---

## Task 11 — Lambda C: SQS → Step Functions Trigger

**Files:** `packages/lambdas/sfn-trigger/src/index.ts`

- [ ] Install dependency: `@aws-sdk/client-sfn`

- [ ] Implement SQS handler:

```typescript
import { SQSHandler } from 'aws-lambda';
import { SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';
import { sessionGuard } from './session-guard';
import { updateSession } from '../../../shared/src/dynamodb-client';
import { JobStatus, SQSJobMessage } from '../../../shared/src/types';

const sfn = new SFNClient({});
const STATE_MACHINE_ARN = process.env.STATE_MACHINE_ARN!;

export const handler: SQSHandler = async (event) => {
  for (const record of event.Records) {
    const message = JSON.parse(record.body) as SQSJobMessage;
    const { job_id, slack_user_id } = message;

    const guard = await sessionGuard(slack_user_id, job_id);

    if (!guard.proceed) {
      console.log(`Skipping job ${job_id}: ${guard.reason}`);
      continue; // message is "successfully processed" — SQS will not retry
    }

    const { executionArn } = await sfn.send(new StartExecutionCommand({
      stateMachineArn: STATE_MACHINE_ARN,
      name: job_id, // unique execution name
      input: JSON.stringify(message),
    }));

    await updateSession(slack_user_id, job_id, {
      status: JobStatus.Running,
      sfn_execution_arn: executionArn,
    });

    console.log(`Started SFN execution ${executionArn} for job ${job_id}`);
  }
};
```

> Lambda C processes records sequentially within a batch. SQS FIFO with `MessageGroupId = job_id` means each job gets its own group; Lambda C will never receive two messages for the same job_id in parallel.

**Tests:** `packages/lambdas/sfn-trigger/tests/index.test.ts`

- [ ] Mock `sessionGuard`, `SFNClient`, `updateSession`
- [ ] Test active session: `StartExecutionCommand` called, `updateSession` called with `Running` status and `sfn_execution_arn`
- [ ] Test abandoned session: no `StartExecutionCommand`, log emitted
- [ ] Test missing session: no `StartExecutionCommand`, log emitted
- [ ] Test multiple records in one batch — each processed independently
- [ ] Test SFN error propagates (causes SQS retry)

---

## Task 12 — Install dependencies and build

- [ ] From project root, install all required packages:

```bash
# packages/shared
cd packages/shared
npm install @aws-sdk/client-dynamodb @aws-sdk/lib-dynamodb @aws-sdk/client-secrets-manager @slack/web-api

# packages/lambdas/webhook-handler
cd packages/lambdas/webhook-handler
npm install uuid
npm install --save-dev @types/uuid aws-sdk-client-mock jest @types/jest ts-jest

# packages/lambdas/sfn-trigger
cd packages/lambdas/sfn-trigger
npm install @aws-sdk/client-sfn
npm install --save-dev aws-sdk-client-mock jest @types/jest ts-jest
```

- [ ] Verify TypeScript compiles without errors:

```bash
cd packages/shared && npx tsc --noEmit
cd packages/lambdas/webhook-handler && npx tsc --noEmit
cd packages/lambdas/sfn-trigger && npx tsc --noEmit
# Expected: no output (clean build)
```

- [ ] Run all tests:

```bash
cd packages/shared && npm test
cd packages/lambdas/webhook-handler && npm test
cd packages/lambdas/sfn-trigger && npm test
# Expected: all test suites pass, 0 failures
```

---

## Task 13 — Deploy to AWS

- [ ] Build Lambda bundles and deploy:

```bash
cd infra
npx cdk deploy MicrositeAgentStack
# Expected output:
# MicrositeAgentStack: deploying...
# MicrositeAgentStack: deployment complete ✅
```

- [ ] Verify Lambda deployments:

```bash
aws lambda get-function --function-name microsite-webhook-handler --query 'Configuration.LastModified'
aws lambda get-function --function-name microsite-sfn-trigger --query 'Configuration.LastModified'
# Expected: recent timestamps (within last 5 minutes)
```

- [ ] Confirm API Gateway URL:

```bash
aws cloudformation describe-stacks --stack-name MicrositeAgentStack \
  --query 'Stacks[0].Outputs[?OutputKey==`ApiGatewayUrl`].OutputValue' \
  --output text
# Expected: https://<id>.execute-api.<region>.amazonaws.com/prod/slack/events
```

- [ ] Store the URL — you will need it for Slack app configuration in Task 14.

---

## Task 14 — Configure Slack App

### 14a. Create the app

- [ ] Go to [api.slack.com/apps](https://api.slack.com/apps)
- [ ] Click **Create New App** → **From scratch**
- [ ] App name: `Samsara Microsite Bot`
- [ ] Workspace: select the Samsara workspace

### 14b. Set Bot Token Scopes

- [ ] In the left sidebar: **OAuth & Permissions**
- [ ] Scroll to **Scopes → Bot Token Scopes**, add:
  - `chat:write`
  - `im:history`
  - `im:write`
  - `files:read`
  - `commands` (for `/microsite-admin` in Phase 10)

### 14c. Enable Event Subscriptions

- [ ] In the left sidebar: **Event Subscriptions** → toggle **Enable Events: ON**
- [ ] Set **Request URL** to: `https://<your-api-gateway-url>/slack/events`
  - Slack will immediately send a `url_verification` POST — Lambda A must be deployed before this step
  - Wait for the green **Verified** checkmark
- [ ] Under **Subscribe to bot events**, add:
  - `message.im`
  - `file_shared`
- [ ] Click **Save Changes**

### 14d. Enable App Home / DMs

- [ ] In the left sidebar: **App Home**
- [ ] Under **Show Tabs → Messages Tab**: toggle ON
- [ ] Check **Allow users to send Slash commands and messages from the messages tab**

### 14e. Install app to workspace

- [ ] In the left sidebar: **OAuth & Permissions** → click **Install to Workspace**
- [ ] Authorize the app
- [ ] Copy the **Bot User OAuth Token** (starts with `xoxb-`)

### 14f. Copy credentials to Secrets Manager

- [ ] Get the **Signing Secret**: left sidebar → **Basic Information** → **App Credentials** → **Signing Secret** → **Show** → copy
- [ ] Update the `microsite/slack` secret in Secrets Manager:

```bash
aws secretsmanager update-secret \
  --secret-id microsite/slack \
  --secret-string '{"bot_token":"xoxb-YOUR-TOKEN","signing_secret":"YOUR-SIGNING-SECRET"}'
# Expected: {"ARN":"...","Name":"microsite/slack","VersionId":"..."}
```

---

## Task 15 — Smoke test

- [ ] Open a Slack DM with `@Samsara Microsite Bot`

- [ ] Send any message from a user NOT on the allowlist:
  - Expected bot reply: `"Sorry, you're not authorized to use this bot. Contact the Growth team to request access."`

- [ ] Add your Slack user ID to the allowlist:

```bash
aws dynamodb put-item \
  --table-name microsite-allowlist \
  --item '{"pk":{"S":"ALLOWLIST#users"},"sk":{"S":"USER#<your-slack-user-id>"}}'
# Expected: no output (success)
```

- [ ] Send any message from the authorized user:
  - Expected bot reply: `"Ready to build your microsite. What's the account name?"`

- [ ] Verify SQS message was enqueued:

```bash
aws sqs get-queue-attributes \
  --queue-url https://sqs.<region>.amazonaws.com/<account>/microsite-jobs.fifo \
  --attribute-names ApproximateNumberOfMessages
# Expected: "ApproximateNumberOfMessages": "0"  (Lambda C consumed it)
```

- [ ] Verify DynamoDB session record was created:

```bash
aws dynamodb scan --table-name microsite-sessions --limit 1
# Expected: one record with status="running" (Lambda C updated it after starting SFN)
```

- [ ] Check Lambda C logs for Step Functions execution start:

```bash
aws logs tail /aws/lambda/microsite-sfn-trigger --since 5m
# Expected: "Started SFN execution arn:aws:states:... for job <uuid>"
```

- [ ] Check Step Functions execution (will fail immediately — state machine stub has no states yet):

```bash
aws stepfunctions list-executions \
  --state-machine-arn <state-machine-arn> \
  --status-filter FAILED
# Expected: one FAILED execution (acceptable — state machine is a stub until Phase 4)
```

---

## Definition of Done

Phase 2 is complete when all of the following are true:

- [ ] All unit tests pass (`npm test` in all three packages returns 0 failures)
- [ ] TypeScript compiles cleanly with no errors in all packages
- [ ] CDK deploy succeeds with no drift
- [ ] Unauthorized user receives correct DM; no SQS message is enqueued
- [ ] Authorized user receives greeting DM; SQS message is consumed; DynamoDB session exists with `status: running`
- [ ] Lambda A responds to Slack in <1s (check CloudWatch `Duration` metric — P99 < 1000ms)
- [ ] Slack app Event Subscriptions URL shows **Verified**
- [ ] No secrets in source code or Lambda environment variables — all secrets from Secrets Manager

---

## Key design decisions

| Decision | Rationale |
|---|---|
| `MessageGroupId = job_id` (not `slack_user_id`) | Prevents slow in-flight jobs from blocking cancellations. Conflict resolution is at the app layer via DynamoDB session status. |
| Lambda A returns 200 even for unauthorized users | Slack retries any non-2xx response. We don't want retry storms for unauthorized users. |
| Secrets cached in module scope | One Secrets Manager call per Lambda cold start. Warm invocations reuse the in-memory cache. |
| `timingSafeEqual` for HMAC comparison | Prevents timing side-channel attacks on signature verification. |
| Session `ttl = now + 86400` | DynamoDB TTL auto-expires stale sessions without a cleanup job. |
| Lambda C skips (not fails) abandoned messages | Returning without error tells SQS the message was processed successfully — no DLQ or retry. |
| Mid-pipeline reply detection via `step` field | Lambda A checks `step.startsWith('awaiting_')` + `sfn_execution_arn` + `task_token` presence before routing as a new request. This is the `waitForTaskToken` resume path for Phase 3+. |
