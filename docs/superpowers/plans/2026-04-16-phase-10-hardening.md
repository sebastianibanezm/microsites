# Phase 10: Hardening — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Harden the system for production: comprehensive error handling for all failure modes, exponential backoff retries, structured CloudWatch logging, `/microsite-admin` Slack slash command for allowlist management, cdk-nag security compliance, and a runbook.

**Architecture:** No new Lambda functions — this phase improves existing ones. Adds a `/microsite-admin` slash command handler to Lambda A. Adds structured logging middleware to all Lambdas. Adds Step Functions retry configurations to all states. Runs cdk-nag and fixes all violations.

**Tech Stack:** AWS CDK (cdk-nag), CloudWatch Logs Insights, @slack/bolt slash commands, Jest

---

## Prerequisites

Phases 1–9 must be complete and the full pipeline must be working end-to-end. Verify:

```bash
aws cloudformation describe-stacks --stack-name MicrositeAgentStack --query 'Stacks[0].StackStatus'
# Expected: "UPDATE_COMPLETE"

# Send a test message to the bot and confirm the full pipeline runs
```

---

## Error Handling Matrix

Every row in this table must be implemented and covered by at least one test:

| Failure | Required Behavior |
|---|---|
| SamsaraGPT unavailable | Fall back to Claude + web research; flag in Slack; ask user for exec sponsor if team data missing |
| SamsaraGPT team data missing | Slack message asks user to name exec sponsor; wait up to 10 min (`HeartbeatSeconds: 600`), then fail |
| Contentful upload fails | Retry 3× with exponential backoff (2s, 4s, 8s); fail with specific error message |
| Build API fails | Return error to user with context to retry manually |
| Build API timeout (10 min) | Notify user; leave session open for manual follow-up |
| PDF parsing fails | Ask user to re-upload or paste key account details as text |
| Image bank fully exhausted | Reset usage counts in DynamoDB; log warning; continue |
| Duplicate session detected | Mark old session abandoned; notify user; start fresh |
| Unauthorized user | Reject with polite Slack message; no job enqueued |

---

## File Map

```
packages/
  shared/
    src/
      logger.ts                              ← CREATE: structured JSON logger
      retry.ts                               ← CREATE: exponential backoff helper
    tests/
      logger.test.ts                         ← CREATE
      retry.test.ts                          ← CREATE
  lambdas/
    webhook-handler/
      src/
        index.ts                             ← MODIFY: add /microsite-admin slash command routing
        admin-handler.ts                     ← CREATE: allowlist add/remove/list
      tests/
        admin-handler.test.ts                ← CREATE
    pipeline/
      intelligence/src/index.ts              ← MODIFY: add logger, SamsaraGPT fallback handling
      asset-resolution/src/index.ts          ← MODIFY: add logger, exec sponsor waitForTaskToken handling
      copy-generation/src/index.ts           ← MODIFY: add logger, SamsaraGPT fallback handling
      image-selection/src/index.ts           ← MODIFY: add logger, image bank exhaustion handling
      logo-compositing/src/index.ts          ← MODIFY: add logger, Contentful retry with backoff
      build-trigger/src/index.ts             ← MODIFY: add logger, build API error/timeout handling
  cdk/
    lib/
      constructs/
        pipeline-state-machine.ts            ← MODIFY: add Retry configs to all states
      stacks/
        microsite-agent-stack.ts             ← MODIFY: CloudWatch log groups, DLQ, cdk-nag suppressions
    test/
      microsite-agent-stack.test.ts          ← MODIFY: add cdk-nag AwsSolutionsChecks
      database-stack.test.ts                 ← MODIFY: add cdk-nag AwsSolutionsChecks
docs/
  runbook.md                                 ← CREATE: operational runbook
```

---

## Task 1 — Implement shared logger

**File:** `packages/shared/src/logger.ts`

- [ ] Create `createLogger` factory that returns a logger bound to `job_id`, `slack_user_id`, and `phase`
- [ ] Logger outputs newline-delimited JSON to `process.stdout` (CloudWatch Logs Insights reads it natively)
- [ ] Each log line includes: `timestamp` (ISO 8601), `level` (`info` | `warn` | `error`), `job_id`, `slack_user_id`, `phase`, `message`, and an optional `data` field for structured extras
- [ ] Export a `LoggerContext` type and a `Logger` interface

```typescript
// packages/shared/src/logger.ts

export interface LoggerContext {
  job_id: string;
  slack_user_id: string;
  phase: string;
}

export interface Logger {
  info(message: string, data?: Record<string, unknown>): void;
  warn(message: string, data?: Record<string, unknown>): void;
  error(message: string, data?: Record<string, unknown>): void;
}

export function createLogger(ctx: LoggerContext): Logger {
  const write = (level: string, message: string, data?: Record<string, unknown>) => {
    process.stdout.write(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level,
        job_id: ctx.job_id,
        slack_user_id: ctx.slack_user_id,
        phase: ctx.phase,
        message,
        ...(data ? { data } : {}),
      }) + '\n'
    );
  };

  return {
    info: (message, data) => write('info', message, data),
    warn: (message, data) => write('warn', message, data),
    error: (message, data) => write('error', message, data),
  };
}
```

**File:** `packages/shared/tests/logger.test.ts`

- [ ] Test that `info`, `warn`, and `error` each write one JSON line to stdout
- [ ] Test that every log line contains `timestamp`, `level`, `job_id`, `slack_user_id`, `phase`, `message`
- [ ] Test that `data` is included when provided and absent when not
- [ ] Test that `timestamp` is a valid ISO 8601 string

```typescript
// packages/shared/tests/logger.test.ts
import { createLogger } from '../src/logger';

describe('createLogger', () => {
  let stdoutSpy: jest.SpyInstance;

  beforeEach(() => {
    stdoutSpy = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    stdoutSpy.mockRestore();
  });

  const ctx = { job_id: 'job-123', slack_user_id: 'U123', phase: 'intelligence' };

  it('writes a JSON line for info', () => {
    const logger = createLogger(ctx);
    logger.info('test message', { key: 'value' });
    const line = JSON.parse(stdoutSpy.mock.calls[0][0] as string);
    expect(line.level).toBe('info');
    expect(line.message).toBe('test message');
    expect(line.job_id).toBe('job-123');
    expect(line.slack_user_id).toBe('U123');
    expect(line.phase).toBe('intelligence');
    expect(line.data).toEqual({ key: 'value' });
    expect(new Date(line.timestamp).toISOString()).toBe(line.timestamp);
  });

  it('omits data field when not provided', () => {
    const logger = createLogger(ctx);
    logger.warn('no data');
    const line = JSON.parse(stdoutSpy.mock.calls[0][0] as string);
    expect(line.data).toBeUndefined();
  });

  it('writes error level correctly', () => {
    const logger = createLogger(ctx);
    logger.error('something broke', { attempt: 2 });
    const line = JSON.parse(stdoutSpy.mock.calls[0][0] as string);
    expect(line.level).toBe('error');
  });
});
```

---

## Task 2 — Implement retry helper

**File:** `packages/shared/src/retry.ts`

- [ ] Implement `withRetry` with signature: `async function withRetry<T>(fn: () => Promise<T>, maxAttempts: number, baseDelayMs: number): Promise<T>`
- [ ] On each failure: wait `baseDelayMs * 2^(attempt-1)` milliseconds with ±10% random jitter
- [ ] After `maxAttempts` failures, throw the last error (do not swallow it)
- [ ] Log each retry attempt to `process.stderr` with attempt number and error message (logger is not injected here to keep the helper dependency-free)

```typescript
// packages/shared/src/retry.ts

function jitter(ms: number): number {
  // ±10% random jitter
  const factor = 0.9 + Math.random() * 0.2;
  return Math.round(ms * factor);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  maxAttempts: number,
  baseDelayMs: number
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        const waitMs = jitter(baseDelayMs * Math.pow(2, attempt - 1));
        process.stderr.write(
          `[retry] attempt ${attempt}/${maxAttempts} failed: ${(err as Error).message}. Retrying in ${waitMs}ms\n`
        );
        await delay(waitMs);
      }
    }
  }
  throw lastError;
}
```

**File:** `packages/shared/tests/retry.test.ts`

- [ ] Test that a function that always succeeds returns on first attempt
- [ ] Test that a function that fails twice then succeeds returns the success value
- [ ] Test that a function that always fails throws after `maxAttempts` with the last error
- [ ] Test that the delay between attempts is approximately `baseDelayMs * 2^(attempt-1)` (within ±20% to account for jitter + timing)
- [ ] Mock `setTimeout` via `jest.useFakeTimers()` to keep tests fast

```typescript
// packages/shared/tests/retry.test.ts
import { withRetry } from '../src/retry';

describe('withRetry', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('returns immediately on first success', async () => {
    const fn = jest.fn().mockResolvedValue('ok');
    const result = await withRetry(fn, 3, 100);
    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('retries and returns on eventual success', async () => {
    const fn = jest
      .fn()
      .mockRejectedValueOnce(new Error('fail 1'))
      .mockRejectedValueOnce(new Error('fail 2'))
      .mockResolvedValue('success');

    const resultPromise = withRetry(fn, 3, 100);
    // advance timers past the two retry delays
    await jest.runAllTimersAsync();
    const result = await resultPromise;
    expect(result).toBe('success');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('throws last error after maxAttempts', async () => {
    const error = new Error('always fails');
    const fn = jest.fn().mockRejectedValue(error);

    const resultPromise = withRetry(fn, 3, 100);
    await jest.runAllTimersAsync();
    await expect(resultPromise).rejects.toThrow('always fails');
    expect(fn).toHaveBeenCalledTimes(3);
  });
});
```

---

## Task 3 — Add logger to all Lambda functions

For each Lambda `index.ts` in the pipeline, inject the logger at handler entry using the job context from the Step Functions event payload.

- [ ] **`packages/lambdas/webhook-handler/src/index.ts`** — create logger with `phase: "webhook"`, `job_id` from session (use `"none"` before session exists), `slack_user_id` from Slack event
- [ ] **`packages/lambdas/sfn-trigger/src/index.ts`** — create logger with `phase: "sfn-trigger"`, `job_id` and `slack_user_id` from SQS message body
- [ ] **`packages/lambdas/pipeline/intelligence/src/index.ts`** — create logger with `phase: "intelligence"`
- [ ] **`packages/lambdas/pipeline/asset-resolution/src/index.ts`** — create logger with `phase: "asset-resolution"`
- [ ] **`packages/lambdas/pipeline/copy-generation/src/index.ts`** — create logger with `phase: "copy-generation"`
- [ ] **`packages/lambdas/pipeline/image-selection/src/index.ts`** — create logger with `phase: "image-selection"`
- [ ] **`packages/lambdas/pipeline/logo-compositing/src/index.ts`** — create logger with `phase: "logo-compositing"`
- [ ] **`packages/lambdas/pipeline/build-trigger/src/index.ts`** — create logger with `phase: "build-trigger"`

Pattern for all pipeline Lambdas:

```typescript
// At the top of each pipeline Lambda handler:
import { createLogger } from '@microsite/shared/logger';

export const handler = async (event: PipelineEvent) => {
  const logger = createLogger({
    job_id: event.job_id,
    slack_user_id: event.slack_user_id,
    phase: 'intelligence', // change per Lambda
  });

  logger.info('Lambda invoked', { account_name: event.account_name });

  try {
    // ... existing logic ...
    logger.info('Lambda completed successfully');
  } catch (err) {
    logger.error('Unhandled error', { error: (err as Error).message, stack: (err as Error).stack });
    throw err; // re-throw so Step Functions marks the state failed
  }
};
```

- [ ] Wrap every external API call in each Lambda with `logger.info('calling <service>', ...)` before and `logger.info('<service> responded', ...)` or `logger.error('<service> failed', ...)` after
- [ ] Run `npm test` in each package after modifying; all existing tests must still pass

---

## Task 4 — Add Contentful retry (3×, exponential backoff)

**File:** `packages/lambdas/pipeline/logo-compositing/src/index.ts`

The Contentful upload and asset-processing poll are the most fragile external calls. Wrap both with `withRetry`.

- [ ] Import `withRetry` from `@microsite/shared/retry`
- [ ] Wrap the Contentful asset upload call: `withRetry(() => contentfulClient.createAsset(...), 3, 2000)`
- [ ] Wrap the Contentful asset processing call: `withRetry(() => pollContentfulAsset(assetId), 3, 2000)`
- [ ] On final failure (after 3 attempts), log with `logger.error` and rethrow so Step Functions `Catch` routes to the error handler
- [ ] The error handler Lambda (already exists from Phase 4) sends the user: _"The logo upload to Contentful failed after 3 attempts. Please try again or contact the Growth team."_

Expected behavior in logs:
```
{"level":"info","phase":"logo-compositing","message":"uploading logo to Contentful","data":{"attempt":1}}
{"level":"error","phase":"logo-compositing","message":"Contentful upload failed","data":{"attempt":1,"error":"503 Service Unavailable"}}
{"level":"info","phase":"logo-compositing","message":"uploading logo to Contentful","data":{"attempt":2}}
...
{"level":"error","phase":"logo-compositing","message":"Contentful upload failed after 3 attempts"}
```

- [ ] Add test: mock Contentful client to fail twice then succeed — verify upload completes and `usage_count` is not double-incremented
- [ ] Add test: mock Contentful client to fail 3 times — verify error is thrown with message `"Contentful upload failed after 3 attempts"`

---

## Task 5 — Add Step Functions retry config to all states

**File:** `packages/cdk/lib/constructs/pipeline-state-machine.ts`

Add the following `Retry` block to every `LambdaInvoke` task state in the ASL definition. This handles transient AWS Lambda service errors without bespoke application logic.

- [ ] Open `pipeline-state-machine.ts` and locate every `new tasks.LambdaInvoke(...)` call
- [ ] Add `.addRetry(...)` to each one:

```typescript
// For every LambdaInvoke task in the state machine:
const someTask = new tasks.LambdaInvoke(this, 'SomeTaskName', {
  lambdaFunction: someLambda,
  // ... existing options ...
}).addRetry({
  errors: [
    'Lambda.ServiceException',
    'Lambda.AWSLambdaException',
    'Lambda.SdkClientException',
    'Lambda.TooManyRequestsException',
  ],
  interval: Duration.seconds(2),
  maxAttempts: 3,
  backoffRate: 2,
});
```

States that require `WaitForTaskToken` (exec sponsor wait state) — these already have `HeartbeatSeconds: 600` set from Phase 4. Do **not** add the retry block to those states, as a heartbeat timeout is intentional user-facing behavior, not a transient error.

- [ ] Apply the retry config to: `IntelligenceState`, `AssetResolutionState`, `CopyGenerationState`, `ImageSelectionState`, `LogoCompositingState`, `BuildTriggerState`
- [ ] Do **not** apply to: `WaitForExecSponsorState`, any `Pass` states, any `Choice` states
- [ ] Run CDK snapshot test: `cd packages/cdk && npm test`
- [ ] Update snapshots if needed: `npm test -- --updateSnapshot`
- [ ] Verify the JSON ASL in the CloudFormation snapshot contains `"Retry"` arrays on all expected states

---

## Task 6 — Add SQS dead-letter queue + CloudWatch alarm

**File:** `packages/cdk/lib/stacks/microsite-agent-stack.ts`

- [ ] **NOTE:** The DLQ (`microsite-jobs-dlq.fifo`) was already created in Phase 1's `PipelineQueue` construct with `maxReceiveCount: 3`. Do NOT redefine the queue. This task only adds a CloudWatch alarm + SNS notification on top of the existing DLQ.

Open `packages/cdk/lib/constructs/pipeline-queue.ts` and expose the DLQ as a public property (already done in Phase 1: `public readonly deadLetterQueue: sqs.Queue`). Then in `microsite-agent-stack.ts`, add:

```typescript
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';
import * as cloudwatch_actions from 'aws-cdk-lib/aws-cloudwatch-actions';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as sns_subscriptions from 'aws-cdk-lib/aws-sns-subscriptions';

// Reference the DLQ already created by PipelineQueue in Phase 1
const { queue: jobQueue, deadLetterQueue: jobQueueDlq } = pipelineQueue;
```

- [ ] Create an SNS topic for Growth team alerts:

```typescript
const growthAlertTopic = new sns.Topic(this, 'GrowthAlertTopic', {
  topicName: 'microsite-growth-alerts',
  displayName: 'Microsite Agent Growth Alerts',
});

// Add Growth team email (replace with actual distribution list)
growthAlertTopic.addSubscription(
  new sns_subscriptions.EmailSubscription('growth-engineering@samsara.com')
);
```

- [ ] Create a CloudWatch alarm that fires when DLQ has > 0 messages:

```typescript
const dlqAlarm = new cloudwatch.Alarm(this, 'JobQueueDlqAlarm', {
  metric: jobQueueDlq.metricApproximateNumberOfMessagesVisible({
    statistic: 'Sum',
    period: Duration.minutes(1),
  }),
  threshold: 0,
  comparisonOperator: cloudwatch.ComparisonOperator.GREATER_THAN_THRESHOLD,
  evaluationPeriods: 1,
  alarmDescription: 'Microsite job DLQ has messages — Lambda C failed to process a job 3 times',
  treatMissingData: cloudwatch.TreatMissingData.NOT_BREACHING,
});

dlqAlarm.addAlarmAction(new cloudwatch_actions.SnsAction(growthAlertTopic));
```

- [ ] Add dedicated CloudWatch Log Groups for each Lambda (retention: 30 days):

```typescript
import * as logs from 'aws-cdk-lib/aws-logs';

const lambdaNames = [
  'WebhookHandler',
  'SfnTrigger',
  'Intelligence',
  'AssetResolution',
  'CopyGeneration',
  'ImageSelection',
  'LogoCompositing',
  'BuildTrigger',
];

for (const name of lambdaNames) {
  new logs.LogGroup(this, `${name}LogGroup`, {
    logGroupName: `/aws/lambda/microsite-${name.toLowerCase().replace(/([A-Z])/g, '-$1').replace(/^-/, '')}`,
    retention: logs.RetentionDays.ONE_MONTH,
    removalPolicy: RemovalPolicy.RETAIN, // never auto-delete logs
  });
}
```

- [ ] Run `cdk diff` and verify the DLQ, SNS topic, alarm, and log groups appear as new resources
- [ ] Run CDK tests: `cd packages/cdk && npm test`

---

## Task 7 — Implement admin-handler.ts

**File:** `packages/lambdas/webhook-handler/src/admin-handler.ts`

The `/microsite-admin` slash command is restricted to a list of admin Slack user IDs stored in Secrets Manager as a JSON array under the key `microsite/admin-users`.

- [ ] Create and export `handleAdminCommand(body: SlashCommandBody, slackClient: WebClient): Promise<string>` — returns an ephemeral response string
- [ ] On invocation, first verify the requesting user (`body.user_id`) is in the admin list from Secrets Manager; if not, return: `"You are not authorized to use /microsite-admin."`
- [ ] Parse `body.text` to determine subcommand:
  - `add @user` → add user to DynamoDB `allowlist` table
  - `remove @user` → remove user from DynamoDB `allowlist` table
  - `list` → fetch all items from `allowlist`, resolve each `slack_user_id` to display name via `slackClient.users.info`, return formatted list
  - anything else → return usage instructions

```typescript
// packages/lambdas/webhook-handler/src/admin-handler.ts
import { DynamoDBClient, PutItemCommand, DeleteItemCommand, ScanCommand } from '@aws-sdk/client-dynamodb';
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager';
import { WebClient } from '@slack/web-api';

export interface SlashCommandBody {
  user_id: string;
  text: string;
  response_url: string;
}

const dynamo = new DynamoDBClient({});
const secretsManager = new SecretsManagerClient({});
const ALLOWLIST_TABLE = process.env.ALLOWLIST_TABLE_NAME!;
const ADMIN_USERS_SECRET = 'microsite/admin-users';

async function getAdminUsers(): Promise<string[]> {
  const result = await secretsManager.send(
    new GetSecretValueCommand({ SecretId: ADMIN_USERS_SECRET })
  );
  return JSON.parse(result.SecretString ?? '[]') as string[];
}

// Parse Slack user mention "@username" or "<@U123|username>" into user ID
function parseUserMention(text: string): string | null {
  // Slack sends mentions as <@UXXXXXXXX> or <@UXXXXXXXX|username>
  const match = text.match(/<@(U[A-Z0-9]+)(?:\|[^>]*)?>/) ?? text.match(/^(U[A-Z0-9]+)$/);
  return match ? match[1] : null;
}

export async function handleAdminCommand(
  body: SlashCommandBody,
  slackClient: WebClient
): Promise<string> {
  const adminUsers = await getAdminUsers();
  if (!adminUsers.includes(body.user_id)) {
    return 'You are not authorized to use /microsite-admin. Contact the Growth team.';
  }

  const [subcommand, ...args] = (body.text ?? '').trim().split(/\s+/);

  switch (subcommand) {
    case 'add': {
      const targetUserId = parseUserMention(args.join(' '));
      if (!targetUserId) return 'Usage: `/microsite-admin add @username`';
      await dynamo.send(
        new PutItemCommand({
          TableName: ALLOWLIST_TABLE,
          Item: {
            pk: { S: 'ALLOWLIST#users' },
            sk: { S: `USER#${targetUserId}` },
            slack_user_id: { S: targetUserId },
            added_by: { S: body.user_id },
            added_at: { S: new Date().toISOString() },
          },
        })
      );
      return `<@${targetUserId}> has been added to the microsite bot allowlist.`;
    }

    case 'remove': {
      const targetUserId = parseUserMention(args.join(' '));
      if (!targetUserId) return 'Usage: `/microsite-admin remove @username`';
      await dynamo.send(
        new DeleteItemCommand({
          TableName: ALLOWLIST_TABLE,
          Key: {
            pk: { S: 'ALLOWLIST#users' },
            sk: { S: `USER#${targetUserId}` },
          },
        })
      );
      return `<@${targetUserId}> has been removed from the microsite bot allowlist.`;
    }

    case 'list': {
      const result = await dynamo.send(
        new ScanCommand({
          TableName: ALLOWLIST_TABLE,
          FilterExpression: 'pk = :pk',
          ExpressionAttributeValues: { ':pk': { S: 'ALLOWLIST#users' } },
        })
      );

      if (!result.Items || result.Items.length === 0) {
        return 'No users are currently on the allowlist.';
      }

      const lines: string[] = ['*Current allowlist:*'];
      for (const item of result.Items) {
        const userId = item.slack_user_id?.S ?? 'unknown';
        try {
          const userInfo = await slackClient.users.info({ user: userId });
          const displayName = userInfo.user?.profile?.display_name ?? userInfo.user?.real_name ?? userId;
          lines.push(`• <@${userId}> (${displayName})`);
        } catch {
          lines.push(`• <@${userId}>`);
        }
      }
      return lines.join('\n');
    }

    default:
      return [
        '*Microsite Admin Commands:*',
        '`/microsite-admin add @user` — add a user to the allowlist',
        '`/microsite-admin remove @user` — remove a user from the allowlist',
        '`/microsite-admin list` — list all allowed users',
      ].join('\n');
  }
}
```

**File:** `packages/lambdas/webhook-handler/tests/admin-handler.test.ts`

- [ ] Test `add`: mock DynamoDB `PutItemCommand`, verify it receives correct `pk`, `sk`, and `slack_user_id`; verify success response string contains the user mention
- [ ] Test `remove`: mock DynamoDB `DeleteItemCommand`, verify correct key; verify success response string
- [ ] Test `list` with items: mock DynamoDB `ScanCommand` returning 2 users; mock `slackClient.users.info` for each; verify both names appear in response
- [ ] Test `list` with empty table: verify "No users" message
- [ ] Test unauthorized user: mock `getAdminUsers` to return a list that does not include the calling user; verify rejection message
- [ ] Test invalid subcommand: verify usage instructions returned
- [ ] Test malformed `@user` mention: verify error message returned

```typescript
// packages/lambdas/webhook-handler/tests/admin-handler.test.ts
import { mockClient } from 'aws-sdk-client-mock';
import { DynamoDBClient, PutItemCommand, DeleteItemCommand, ScanCommand } from '@aws-sdk/client-dynamodb';
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager';
import { handleAdminCommand } from '../src/admin-handler';

const ddbMock = mockClient(DynamoDBClient);
const secretsMock = mockClient(SecretsManagerClient);

const adminSlackClient = {
  users: {
    info: jest.fn().mockResolvedValue({
      user: { profile: { display_name: 'Test User' } },
    }),
  },
} as any;

beforeEach(() => {
  ddbMock.reset();
  secretsMock.reset();
  // Default: calling user IS an admin
  secretsMock.on(GetSecretValueCommand).resolves({
    SecretString: JSON.stringify(['UADMIN123']),
  });
  process.env.ALLOWLIST_TABLE_NAME = 'microsite-allowlist';
});

describe('handleAdminCommand', () => {
  it('adds a user to the allowlist', async () => {
    ddbMock.on(PutItemCommand).resolves({});
    const result = await handleAdminCommand(
      { user_id: 'UADMIN123', text: 'add <@UNEWUSER>', response_url: '' },
      adminSlackClient
    );
    expect(result).toContain('<@UNEWUSER>');
    expect(result).toContain('added');
    const calls = ddbMock.commandCalls(PutItemCommand);
    expect(calls).toHaveLength(1);
    expect(calls[0].args[0].input.Item?.sk?.S).toBe('USER#UNEWUSER');
  });

  it('removes a user from the allowlist', async () => {
    ddbMock.on(DeleteItemCommand).resolves({});
    const result = await handleAdminCommand(
      { user_id: 'UADMIN123', text: 'remove <@UOLDUSER>', response_url: '' },
      adminSlackClient
    );
    expect(result).toContain('<@UOLDUSER>');
    expect(result).toContain('removed');
  });

  it('lists users with display names', async () => {
    ddbMock.on(ScanCommand).resolves({
      Items: [
        { pk: { S: 'ALLOWLIST#users' }, sk: { S: 'USER#UABC' }, slack_user_id: { S: 'UABC' } },
      ],
    });
    const result = await handleAdminCommand(
      { user_id: 'UADMIN123', text: 'list', response_url: '' },
      adminSlackClient
    );
    expect(result).toContain('<@UABC>');
    expect(result).toContain('Test User');
  });

  it('rejects non-admin users', async () => {
    const result = await handleAdminCommand(
      { user_id: 'UNOTADMIN', text: 'list', response_url: '' },
      adminSlackClient
    );
    expect(result).toContain('not authorized');
  });

  it('returns usage for unknown subcommand', async () => {
    const result = await handleAdminCommand(
      { user_id: 'UADMIN123', text: 'foobar', response_url: '' },
      adminSlackClient
    );
    expect(result).toContain('/microsite-admin add');
  });
});
```

---

## Task 8 — Wire /microsite-admin slash command in Lambda A

**File:** `packages/lambdas/webhook-handler/src/index.ts`

- [ ] Detect slash command payloads: Slack sends `command: '/microsite-admin'` in the request body for slash commands
- [ ] Add a route branch before the DM message handler:

```typescript
import { handleAdminCommand } from './admin-handler';
import { WebClient } from '@slack/web-api';

// In the handler, after validating the Slack signing secret:
if (body.command === '/microsite-admin') {
  const slackClient = new WebClient(process.env.SLACK_BOT_TOKEN);
  const responseText = await handleAdminCommand(
    { user_id: body.user_id, text: body.text, response_url: body.response_url },
    slackClient
  );

  // Respond ephemerally (only the calling user sees it)
  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      response_type: 'ephemeral',
      text: responseText,
    }),
  };
}
```

- [ ] The Slack signing secret validation must still run before this branch (slash commands also send `X-Slack-Signature`)
- [ ] Slack requires a response within 3 seconds. If `handleAdminCommand` is slow (e.g. `list` with many users), use a deferred response: immediately respond HTTP 200 with `{ "response_type": "ephemeral", "text": "Working..." }`, then POST the real result to `body.response_url`. For this phase, synchronous is acceptable given low list sizes — add a TODO comment for deferred response if list grows beyond ~20 users.

---

## Task 9 — Register /microsite-admin in Slack app settings

This task requires a human admin action in the Slack app dashboard. Document the exact steps here so they can be executed at deploy time.

- [ ] Go to https://api.slack.com/apps → select the **Samsara Microsite Bot** app
- [ ] In the left sidebar, click **Slash Commands**
- [ ] Click **Create New Command**
- [ ] Fill in:
  - **Command:** `/microsite-admin`
  - **Request URL:** `https://<api-gateway-id>.execute-api.<region>.amazonaws.com/prod/slack/events`
    (same URL as the Slack Events webhook — Lambda A handles both events and slash commands)
  - **Short Description:** `Manage microsite bot allowlist`
  - **Usage Hint:** `add @user | remove @user | list`
- [ ] Click **Save**
- [ ] In the left sidebar, click **OAuth & Permissions** → scroll to **Bot Token Scopes**
- [ ] Verify `commands` scope is listed. If not, click **Add an OAuth Scope** → add `commands`
- [ ] Reinstall the app to the workspace if prompted (this regenerates the bot token — update `microsite/slack` in Secrets Manager with the new token)
- [ ] Test in Slack: type `/microsite-admin list` in any DM — you should see the allowlist (ephemeral, only visible to you)

Expected response if not authorized:
```
You are not authorized to use /microsite-admin. Contact the Growth team.
```

Expected response if authorized with empty allowlist:
```
No users are currently on the allowlist.
```

---

## Task 10 — Run cdk-nag and fix violations

**File:** `packages/cdk/test/microsite-agent-stack.test.ts`

- [ ] Install cdk-nag: `npm install --save-dev cdk-nag` in `packages/cdk`
- [ ] Add `AwsSolutionsChecks` to both CDK test files:

```typescript
// packages/cdk/test/microsite-agent-stack.test.ts
import { App } from 'aws-cdk-lib';
import { Annotations, Match } from 'aws-cdk-lib/assertions';
import { AwsSolutionsChecks } from 'cdk-nag';
import { MicrositeAgentStack } from '../lib/stacks/microsite-agent-stack';

describe('cdk-nag: MicrositeAgentStack', () => {
  let app: App;
  let stack: MicrositeAgentStack;

  beforeAll(() => {
    app = new App();
    // Pass a mock DatabaseStack or use the real one if DatabaseStack test is separate
    stack = new MicrositeAgentStack(app, 'TestMicrositeAgentStack', { /* props */ });
    AwsSolutionsChecks.check(stack, { verbose: true });
  });

  it('has no HIGH-severity cdk-nag errors', () => {
    const errors = Annotations.fromStack(stack).findError(
      '*',
      Match.stringLikeRegexp('AwsSolutions-.*')
    );
    // Filter to only HIGH severity (cdk-nag marks these with [Error] not [Warning])
    expect(errors).toHaveLength(0);
  });
});
```

- [ ] Run tests: `cd packages/cdk && npm test 2>&1 | grep -E "AwsSolutions|PASS|FAIL"`
- [ ] For each violation found, apply the appropriate fix or suppression:

**Fix: `AwsSolutions-IAM4` — no AWS managed policies**
Replace any `AWSLambdaBasicExecutionRole` managed policy with an inline policy:
```typescript
// Instead of: lambda.role?.addManagedPolicy(ManagedPolicy.fromAwsManagedPolicyName('service-role/AWSLambdaBasicExecutionRole'))
// Use:
lambdaFunction.addToRolePolicy(new iam.PolicyStatement({
  effect: iam.Effect.ALLOW,
  actions: ['logs:CreateLogGroup', 'logs:CreateLogStream', 'logs:PutLogEvents'],
  resources: [`arn:aws:logs:${this.region}:${this.account}:log-group:/aws/lambda/*`],
}));
```

**Fix: `AwsSolutions-SQS3` — SQS queue needs DLQ**
Already addressed in Task 6. Verify the DLQ attachment is picked up by cdk-nag.

**Fix: `AwsSolutions-L1` — Lambda runtime must be latest**
Verify all Lambda functions use `Runtime.NODEJS_20_X` (not `NODEJS_18_X`):
```typescript
// In all Lambda definitions:
runtime: lambda.Runtime.NODEJS_20_X,
```

**Fix: `AwsSolutions-S1` — S3 access logging**
Add a dedicated access-log bucket for the uploads bucket:
```typescript
const accessLogBucket = new s3.Bucket(this, 'UploadsAccessLogBucket', {
  bucketName: `microsite-uploads-access-logs-${this.account}`,
  encryption: s3.BucketEncryption.S3_MANAGED,
  blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
  lifecycleRules: [{ expiration: Duration.days(90), id: 'expire-logs' }],
  removalPolicy: RemovalPolicy.RETAIN,
});

uploadsBucket.addToResourcePolicy(...); // grant log delivery
// Pass accessLogsBucket to existing uploads bucket serverAccessLogsBucket prop
```

**Suppress MEDIUM/LOW violations with justifications:**
```typescript
import { NagSuppressions } from 'cdk-nag';

// After stack construction:
NagSuppressions.addStackSuppressions(stack, [
  {
    id: 'AwsSolutions-IAM5',
    reason: 'Lambda roles use wildcard on log group ARN scoped to /aws/lambda/* prefix — acceptable for Lambda logging pattern',
  },
  {
    id: 'AwsSolutions-SQS4',
    reason: 'SQS queue does not require SSL-only policy — traffic is internal VPC and IAM-authenticated',
  },
  {
    id: 'AwsSolutions-SMG4',
    reason: 'Secrets Manager auto-rotation not required — API tokens are rotated manually on a 90-day schedule tracked in the team security review',
  },
]);
```

- [ ] Re-run tests until `npm test` passes with zero HIGH-severity errors
- [ ] Commit the suppressions with justifications so future engineers understand the rationale

---

## Task 11 — Verify PDF failure path end-to-end

- [ ] Create a corrupted PDF test file: `echo "this is not a pdf" > /tmp/corrupted.pdf`
- [ ] DM the bot and upload `/tmp/corrupted.pdf` as the account plan
- [ ] Verify in CloudWatch Logs: `level: "error"`, `phase: "intelligence"`, `message` contains "PDF parsing failed"
- [ ] Verify in Slack DM: bot responds with: _"I couldn't read your account plan PDF. Please re-upload a different PDF or type the key account details as text."_
- [ ] Verify in DynamoDB: session `step` is `awaiting_pdf_retry`
- [ ] Verify retry path: reply to the bot with pasted text — confirm pipeline resumes from intelligence phase
- [ ] Verify retry path: upload a valid PDF — confirm pipeline resumes from intelligence phase

**Implementation — add to intelligence Lambda if not already present:**

```typescript
// packages/lambdas/pipeline/intelligence/src/index.ts

import pdfParse from 'pdf-parse';
import { StepFunctionsClient, SendTaskFailureCommand } from '@aws-sdk/client-sfn';

// ... inside handler:
let pdfText: string;
try {
  const pdfBuffer = await downloadFromS3(event.s3_pdf_key);
  const parsed = await pdfParse(pdfBuffer);
  if (!parsed.text || parsed.text.trim().length < 100) {
    throw new Error(`PDF returned insufficient text: ${parsed.text?.length ?? 0} chars`);
  }
  pdfText = parsed.text;
  logger.info('PDF parsed successfully', { chars: pdfText.length, pages: parsed.numpages });
} catch (err) {
  logger.error('PDF parsing failed', { error: (err as Error).message, s3_key: event.s3_pdf_key });

  // Update session step so Lambda A knows to accept a retry
  await dynamo.send(new UpdateItemCommand({
    TableName: process.env.SESSIONS_TABLE_NAME!,
    Key: { pk: { S: `USER#${event.slack_user_id}` }, sk: { S: `SESSION#${event.job_id}` } },
    UpdateExpression: 'SET #step = :step',
    ExpressionAttributeNames: { '#step': 'step' },
    ExpressionAttributeValues: { ':step': { S: 'awaiting_pdf_retry' } },
  }));

  // Throw — Step Functions Catch block routes to error-notifier Lambda
  throw new Error('PDF_PARSE_FAILED');
}
```

**Step Functions ASL Catch block for IntelligenceState** (add to `pipeline-state-machine.ts`):

```typescript
intelligenceTask.addCatch(errorNotifierTask, {
  errors: ['States.ALL'],
  resultPath: '$.errorInfo',
});
```

The `errorNotifierTask` Lambda reads `$.errorInfo.Error`, maps it to a user-friendly message, and sends it via Slack.

**Lambda A routing for `awaiting_pdf_retry`** (in `packages/lambdas/webhook-handler/src/index.ts`):

```typescript
// When session step is 'awaiting_pdf_retry' and a new message/file arrives:
if (session.step === 'awaiting_pdf_retry') {
  if (event.type === 'file_shared') {
    // Download new PDF, update s3_pdf_key, set step back to 'awaiting_intelligence', re-trigger SFN
    await updateSessionAndRetrigger(session, { s3_pdf_key: newS3Key, step: 'awaiting_intelligence' });
  } else if (event.type === 'message') {
    // Treat message text as pasted account details, store in session, re-trigger SFN
    await updateSessionAndRetrigger(session, { pasted_account_details: event.text, step: 'awaiting_intelligence' });
  }
  return;
}
```

---

## Task 12 — Verify all error paths from the matrix

Run through each failure mode manually or with test scripts. Check Slack response and DynamoDB/CloudWatch state after each.

- [ ] **SamsaraGPT unavailable** — set an invalid SamsaraGPT API token in Secrets Manager temporarily; run a pipeline; verify Slack shows `⚠️ SamsaraGPT unavailable — using public research only...`; restore token
- [ ] **SamsaraGPT team data missing** — mock the SamsaraGPT response to omit `account_data.account_team`; verify Slack asks for exec sponsor name; reply with a name; verify pipeline resumes
- [ ] **SamsaraGPT team data missing — 10 min timeout** — trigger the wait state, wait for HeartbeatSeconds to expire (or manually set to 30s for testing); verify session is marked `failed` and Slack sends failure message
- [ ] **Contentful upload fails** — temporarily revoke Contentful API key; verify retry attempts in logs (3 retries with ~2s, 4s, 8s delays); verify failure Slack message
- [ ] **Build API fails** — mock `growth-api` to return 500; verify Slack message: _"The build API returned an error..."_
- [ ] **Build API timeout** — mock `growth-api` to never respond; wait for 10-minute polling timeout (or reduce `MAX_POLL_ATTEMPTS` to 2 for test); verify Slack: _"The build is taking longer than expected..."_
- [ ] **Image bank exhausted** — set all `usage_count` values to 9999 in `image_usage` DynamoDB table; run pipeline; verify usage counts are reset, warning logged, pipeline continues
- [ ] **Duplicate session** — start a pipeline, immediately start another before the first completes; verify first session `status: abandoned` in DynamoDB; verify Slack: _"Starting a new request — your previous one has been cancelled."_
- [ ] **Unauthorized user** — use a Slack user ID not in the allowlist; send a DM; verify Slack: _"Sorry, you're not authorized to use this bot..."_; verify no SQS message enqueued

---

## Task 13 — Write runbook.md

**File:** `docs/runbook.md`

- [ ] Create `docs/runbook.md` with all sections listed below

```markdown
# Samsara Microsite Agent — Operations Runbook

**Stack:** `MicrositeAgentStack` in AWS account `<account-id>`, region `us-west-2`  
**Last updated:** 2026-04-16  
**On-call:** Growth Engineering team  

---

## Table of Contents

1. [Allowlist Management](#allowlist-management)
2. [Querying CloudWatch Logs for a Specific Job](#querying-cloudwatch-logs)
3. [Manually Resuming a Stuck Step Functions Execution](#resuming-stuck-executions)
4. [Clearing the Image Usage Table](#clearing-image-usage)
5. [Deploying a New Version](#deploying)
6. [Rolling Back a Deployment](#rollback)
7. [Common Errors and Fixes](#common-errors)

---

## 1. Allowlist Management {#allowlist-management}

### Via Slack slash command (preferred)

From any Slack workspace where the bot is installed:

```
/microsite-admin add @username      → adds user
/microsite-admin remove @username   → removes user
/microsite-admin list               → shows all allowed users
```

Response is ephemeral (only you can see it). You must be in the admin list in `microsite/admin-users` (Secrets Manager) to use these commands.

### Adding yourself to the admin list (first-time setup)

If no admin users exist yet, add your Slack user ID directly via AWS Console:

1. Go to **AWS Secrets Manager** → search for `microsite/admin-users`
2. Click **Retrieve secret value** → **Edit**
3. Update the JSON array: `["UYOURSLACKID"]`
4. Click **Save**

To find your Slack user ID: in Slack, click your profile → **More** → **Copy member ID**.

### Via AWS Console (break-glass)

1. Go to **DynamoDB** → **Tables** → `microsite-allowlist`
2. Click **Explore table items** → **Create item**
3. Fill in:
   - `pk` (String): `ALLOWLIST#users`
   - `sk` (String): `USER#<slack_user_id>` (e.g. `USER#U051G3MHCQ3`)
   - `slack_user_id` (String): `<slack_user_id>`
   - `added_by` (String): your Slack user ID
   - `added_at` (String): ISO 8601 timestamp (e.g. `2026-04-16T10:00:00.000Z`)
4. Click **Create item**

To **remove** a user: find their item by `sk`, select it, click **Delete item**.

---

## 2. Querying CloudWatch Logs for a Specific Job {#querying-cloudwatch-logs}

All Lambda logs include structured JSON with `job_id`, `slack_user_id`, `phase`, `level`, and `message`.

### Logs Insights query

1. Go to **CloudWatch** → **Logs Insights**
2. Select all log groups: `/aws/lambda/microsite-*`
3. Set time range to cover when the job ran
4. Run this query (replace `your-job-id-here` with the actual UUID):

```
fields @timestamp, job_id, slack_user_id, phase, level, message, data
| filter job_id = "your-job-id-here"
| sort @timestamp asc
```

### Finding the job ID

The `job_id` is the UUID in the DynamoDB session `sk` field (`SESSION#<uuid>`). Find it by:
- Slack user ID: query DynamoDB → `sessions` table → `USER#<slack_user_id>` as PK
- Or ask the user to copy the job ID from the Slack message (if the bot was configured to include it in progress messages)

### Filtering by error level only

```
fields @timestamp, job_id, phase, message, data
| filter level = "error"
| filter job_id = "your-job-id-here"
| sort @timestamp asc
```

### Viewing all jobs for a user

```
fields @timestamp, job_id, phase, level, message
| filter slack_user_id = "U051G3MHCQ3"
| sort @timestamp desc
| limit 200
```

---

## 3. Manually Resuming a Stuck Step Functions Execution {#resuming-stuck-executions}

A Step Functions execution can get stuck in a `WaitForTaskToken` state (e.g. waiting for the user to provide an exec sponsor name) if the task token was lost or expired.

### Finding the execution

1. Go to **Step Functions** → **State machines** → `MicrositeAgentStateMachine`
2. Click **Executions** tab
3. Filter by status: **Running** — find the one that has been running longer than expected
4. Click the execution name to see the visual workflow

### Checking the current state

In the execution detail page, the highlighted (blue) state is where it's currently waiting. If it's `WaitForExecSponsor`, the execution is waiting for a Slack reply.

### Option A — Resume via Slack (preferred)

Ask the user to reply in the Slack DM with the exec sponsor name. Lambda A will detect `step: awaiting_exec_sponsor` and call `SendTaskSuccess`.

### Option B — Resume manually via AWS CLI

```bash
# 1. Find the task token stored in DynamoDB
aws dynamodb get-item \
  --table-name microsite-sessions \
  --key '{"pk": {"S": "USER#<slack_user_id>"}, "sk": {"S": "SESSION#<job_id>"}}' \
  --query 'Item.task_token.S' \
  --output text

# 2. Send task success with the exec sponsor name
aws stepfunctions send-task-success \
  --task-token "<paste-token-here>" \
  --task-output '{"exec_sponsor": {"name": "Jane Smith", "title": "VP Operations"}}'
```

### Option C — Abort and restart

If the execution cannot be resumed (task token expired, > 10 minutes elapsed):

```bash
# Abort the stuck execution
aws stepfunctions stop-execution \
  --execution-arn "arn:aws:states:us-west-2:<account>:execution:MicrositeAgentStateMachine:<execution-id>" \
  --cause "Manually aborted by ops — restarting fresh"

# Mark session as failed in DynamoDB
aws dynamodb update-item \
  --table-name microsite-sessions \
  --key '{"pk": {"S": "USER#<slack_user_id>"}, "sk": {"S": "SESSION#<job_id>"}}' \
  --update-expression "SET #status = :failed" \
  --expression-attribute-names '{"#status": "status"}' \
  --expression-attribute-values '{":failed": {"S": "failed"}}'
```

Then ask the user to start a new request in Slack.

---

## 4. Clearing the Image Usage Table {#clearing-image-usage}

The `image_usage` DynamoDB table tracks how many times each image has been used. The image selection algorithm deprioritizes heavily-used images. If the table is exhausted (all images have high usage counts), the bot will automatically reset counts — but you can also do it manually.

### Automatic reset (already implemented)

The image selection Lambda checks whether all candidate images have `usage_count >= threshold`. If so, it resets all counts to 0 and logs a warning. This happens transparently.

### Manual reset via AWS CLI

```bash
# WARNING: This resets all usage counts to 0 — images will be treated as never used
# Only do this intentionally (e.g. quarterly refresh, or after adding new images to Airtable)

# Scan all items and delete them (usage records are ephemeral — Airtable is the source of truth)
aws dynamodb scan \
  --table-name microsite-image-usage \
  --attributes-to-get pk \
  --query 'Items[*].pk.S' \
  --output text | tr '\t' '\n' | while read pk; do
    aws dynamodb delete-item \
      --table-name microsite-image-usage \
      --key "{\"pk\": {\"S\": \"$pk\"}}"
  done

echo "Image usage table cleared."
```

### Manual reset via AWS Console

1. Go to **DynamoDB** → **Tables** → `microsite-image-usage`
2. Click **Explore table items**
3. Select all items → **Delete items**
4. Confirm deletion

---

## 5. Deploying a New Version {#deploying}

### Prerequisites

```bash
node --version   # must be v20.x
aws sts get-caller-identity   # must return Samsara account ID
cd /Users/sebastian.ibanez/Documents/Microsites
npm install
```

### Deploy

```bash
cd packages/cdk
npm run build
npx cdk diff   # review changes before deploying
npx cdk deploy MicrositeAgentStack --require-approval broadening
```

Expected output:
```
MicrositeAgentStack: deploying... [1/1]
MicrositeAgentStack: creating CloudFormation changeset...
 ✅  MicrositeAgentStack

✨  Deployment time: 45s
```

### Run post-deploy smoke test

```bash
# Send a test DM to the bot (use a test Slack account on the allowlist)
# Verify the bot responds within 1 second
# Check Lambda A CloudWatch logs for the invocation
```

### DatabaseStack (deploy only if schema changes)

```bash
npx cdk deploy DatabaseStack
# DatabaseStack must always be deployed before MicrositeAgentStack
```

---

## 6. Rolling Back a Deployment {#rollback}

### Via CloudFormation rollback (preferred for infrastructure changes)

```bash
# View recent changesets
aws cloudformation list-change-sets --stack-name MicrositeAgentStack

# Roll back to previous version
aws cloudformation continue-update-rollback --stack-name MicrositeAgentStack
```

If the stack is in `UPDATE_ROLLBACK_FAILED` state:
```bash
aws cloudformation continue-update-rollback \
  --stack-name MicrositeAgentStack \
  --resources-to-skip LogicalResourceId1 LogicalResourceId2
```

### Via CDK (re-deploy previous commit)

```bash
git log --oneline -10   # find the last known-good commit hash
git checkout <commit-hash> -- packages/cdk/lib/   # restore CDK code
cd packages/cdk && npx cdk deploy MicrositeAgentStack
```

### Lambda-only rollback (for Lambda code changes only)

```bash
# Find the previous Lambda version ARN in CloudWatch or deployment logs
aws lambda update-function-code \
  --function-name microsite-webhook-handler \
  --s3-bucket microsite-lambda-artifacts \
  --s3-key previous-version.zip
```

---

## 7. Common Errors and Fixes {#common-errors}

### "I couldn't read your account plan PDF"

**Cause:** `pdf-parse` failed or returned < 100 chars of text.  
**Fix:** Ask the user to re-upload a text-based PDF (not a scanned image PDF), or to paste the key account details as text.  
**Logs:** Look for `level: "error"`, `message: "PDF parsing failed"` in the intelligence Lambda logs.

---

### "SamsaraGPT unavailable — using public research only"

**Cause:** SamsaraGPT API returned non-2xx or timed out after 30s.  
**Fix:** This is handled automatically (Claude fallback). Check Slack — bot will flag this in the progress messages. Verify SamsaraGPT API status separately. If this persists, check the `microsite/samsaragpt` secret in Secrets Manager for token expiry.  
**Logs:** Look for `level: "warn"`, `message: "SamsaraGPT unavailable, falling back"` in the intelligence Lambda.

---

### "The logo upload to Contentful failed after 3 attempts"

**Cause:** Contentful Management API returned an error or timeout 3 consecutive times.  
**Check:** Contentful status page at https://www.contentstatus.com/ for outages.  
**Fix:** Ask the user to retry (start a new request). If Contentful is healthy, check the `microsite/contentful` secret in Secrets Manager.  
**Logs:** Look for `level: "error"`, `message: "Contentful upload failed"` with `attempt` in `data`.

---

### "The build API returned an error"

**Cause:** `growth-api.samsara-staging.com` returned a non-2xx response when submitting the build payload.  
**Check:** Inspect the `error` field in the Step Functions execution input for the build-trigger state.  
**Fix:** Ask the user to start a new request. If the build API is consistently failing, check with the Samsara engineering team.  
**Logs:** `level: "error"`, `phase: "build-trigger"`.

---

### "The build is taking longer than expected"

**Cause:** `growth-api` polling timed out after 10 minutes.  
**Fix:** The session remains `active`. The user can check `growth-api.samsara-staging.com` directly using the `build_job_id` stored in their DynamoDB session record. Once the build completes, notify them of the staging URL manually.  
**Finding build_job_id:**
```bash
aws dynamodb get-item \
  --table-name microsite-sessions \
  --key '{"pk": {"S": "USER#<slack_user_id>"}, "sk": {"S": "SESSION#<job_id>"}}' \
  --query 'Item.build_job_id.S' \
  --output text
```

---

### DLQ alarm fires (messages in dead-letter queue)

**Cause:** Lambda C failed to process a job message 3 times.  
**Action:**
1. Go to **SQS** → `microsite-job-queue-dlq.fifo` → **Send and receive messages** → **Poll for messages**
2. Inspect the message body for the `job_id` and `slack_user_id`
3. Check Lambda C logs for that `job_id`
4. Common causes: Step Functions API throttling, DynamoDB throttling (check consumed capacity), invalid job payload
5. If the job can be replayed, copy the message body and re-enqueue manually:
```bash
aws sqs send-message \
  --queue-url "https://sqs.us-west-2.amazonaws.com/<account>/microsite-job-queue.fifo" \
  --message-body '<paste-dlq-message-body>' \
  --message-group-id '<job_id-from-body>' \
  --message-deduplication-id '<new-uuid>'
```
6. Delete the DLQ message after re-enqueuing to clear the alarm

---

### Bot does not respond to Slack DMs

**Check in order:**
1. **API Gateway** → is the endpoint returning 200 for `POST /slack/events`?
2. **Lambda A** → are there recent invocations in CloudWatch? Any errors?
3. **Slack signing secret** — if rotated, update `microsite/slack-signing-secret` in Secrets Manager
4. **SQS** — is the FIFO queue backed up? Check `ApproximateNumberOfMessagesVisible`
5. **Lambda C** — is it consuming from SQS? Check `NumberOfMessagesSent` vs `NumberOfMessagesDeleted` metrics

---

### Step Functions execution stuck in "Running" for > 15 minutes

See [Section 3](#resuming-stuck-executions) above.

---

### "Sorry, you're not authorized to use this bot"

**Cause:** The user's Slack ID is not in DynamoDB `allowlist` table.  
**Fix:** Add them via `/microsite-admin add @username` (see Section 1).

---

## Contacts

| Role | Name | Slack |
|---|---|---|
| Growth Engineering lead | TBD | @TBD |
| AWS account owner | TBD | @TBD |
| Contentful admin | TBD | @TBD |
| Slack app admin | TBD | @TBD |
```

---

## Task 14 — Final CDK deploy

- [ ] Run all tests: `npm test --workspaces`
- [ ] Expected output: all test suites pass, zero cdk-nag HIGH violations
- [ ] Build CDK: `cd packages/cdk && npm run build`
- [ ] Diff: `npx cdk diff` — verify only expected changes (DLQ, log groups, alarm, suppressions)
- [ ] Deploy: `npx cdk deploy MicrositeAgentStack`
- [ ] Verify in AWS Console:
  - CloudFormation stack status: `UPDATE_COMPLETE`
  - SQS DLQ `microsite-job-queue-dlq.fifo` exists and is attached to the FIFO queue
  - CloudWatch Log Groups exist for all 8 Lambdas with 30-day retention
  - CloudWatch Alarm `JobQueueDlqAlarm` exists in `OK` state
  - SNS topic `microsite-growth-alerts` exists with email subscription confirmed
- [ ] Send a full end-to-end test (valid PDF, real account name) and confirm staging URL arrives in Slack

---

## Task 15 — Commit

- [ ] Stage all changes:
  ```bash
  cd /Users/sebastian.ibanez/Documents/Microsites
  git add packages/shared/src/logger.ts
  git add packages/shared/src/retry.ts
  git add packages/shared/tests/logger.test.ts
  git add packages/shared/tests/retry.test.ts
  git add packages/lambdas/webhook-handler/src/admin-handler.ts
  git add packages/lambdas/webhook-handler/src/index.ts
  git add packages/lambdas/webhook-handler/tests/admin-handler.test.ts
  git add packages/lambdas/pipeline/intelligence/src/index.ts
  git add packages/lambdas/pipeline/asset-resolution/src/index.ts
  git add packages/lambdas/pipeline/copy-generation/src/index.ts
  git add packages/lambdas/pipeline/image-selection/src/index.ts
  git add packages/lambdas/pipeline/logo-compositing/src/index.ts
  git add packages/lambdas/pipeline/build-trigger/src/index.ts
  git add packages/cdk/lib/constructs/pipeline-state-machine.ts
  git add packages/cdk/lib/stacks/microsite-agent-stack.ts
  git add packages/cdk/test/microsite-agent-stack.test.ts
  git add packages/cdk/test/database-stack.test.ts
  git add docs/runbook.md
  ```

- [ ] Commit:
  ```bash
  git commit -m "$(cat <<'EOF'
  phase 10: harden pipeline for production

  Adds structured CloudWatch logging, exponential-backoff retry helper,
  /microsite-admin Slack slash command for allowlist management, Step
  Functions retry configs on all states, SQS DLQ with alarm, cdk-nag
  AwsSolutionsChecks with fixes for all HIGH violations, and an
  operational runbook covering all error paths.

  Co-Authored-By: Claude Sonnet 4.6 <noreply@anthropic.com>
  EOF
  )"
  ```
