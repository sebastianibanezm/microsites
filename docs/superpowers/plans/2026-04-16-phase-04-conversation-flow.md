# Phase 4: Conversation Flow — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the Step Functions ASL state machine with all pipeline states (using stub Lambdas for phases 5-9), and implement the input collection conversation (account name → PDF → logo → notes) with session step routing in Lambda A.

**Architecture:** Step Functions STANDARD workflow with states: InputCollection → IntelligenceParallel → AssetResolutionParallel → CopyGeneration → ImageSelection → JSONAssembly → BuildTrigger → Notify. Input collection happens in Lambda A via DynamoDB session `step` field routing — not in Step Functions. Step Functions starts AFTER all inputs are collected. Each state invokes a Lambda function; pipeline phase Lambdas are stubs that return `{ status: "ok" }` in this phase.

**Tech Stack:** AWS Step Functions (ASL JSON), AWS CDK Step Functions constructs, @aws-sdk/client-s3, pdf-parse, Jest

---

## Prerequisites

Phases 1–3 must be complete. Verify:

```bash
# Lambda A and C deployed
aws lambda get-function --function-name microsite-webhook-handler --query 'Configuration.FunctionName'
# Expected: "microsite-webhook-handler"

aws lambda get-function --function-name microsite-sfn-trigger --query 'Configuration.FunctionName'
# Expected: "microsite-sfn-trigger"

# DynamoDB sessions table has step field support (no schema change needed — it's schemaless)
aws dynamodb describe-table --table-name microsite-sessions --query 'Table.TableName'
# Expected: "microsite-sessions"

# S3 bucket exists (created in Phase 1)
aws s3 ls | grep microsite
# Expected: bucket with "microsite" in the name
```

All of the following must exist from prior phases:
- `packages/shared/src/types.ts` — Session type with `step` field
- `packages/shared/src/dynamodb-client.ts` — `getSession`, `putSession`, `updateSession`
- `packages/lambdas/webhook-handler/src/index.ts` — baseline handler
- `packages/lambdas/sfn-trigger/src/index.ts` — SQS consumer
- `packages/cdk/lib/microsite-agent-stack.ts` — CDK stack

---

## File Map

```
packages/
  cdk/
    lib/
      constructs/
        pipeline-state-machine.ts   ← REPLACE stub: full ASL with all pipeline states
  lambdas/
    webhook-handler/
      src/
        index.ts                    ← MODIFY: add step routing for input collection
        input-router.ts             ← CREATE: routes messages based on session step field
      tests/
        input-router.test.ts        ← CREATE
    pipeline/
      collect-inputs/
        src/
          index.ts                  ← CREATE: final input validation + SFN start
        tests/
          index.test.ts             ← CREATE
      stubs/
        intelligence/
          src/
            index.ts                ← CREATE: returns { status: "ok" }
        asset-resolution/
          src/
            index.ts                ← CREATE: returns { status: "ok" }
        copy-generation/
          src/
            index.ts                ← CREATE: returns { status: "ok" }
        image-selection/
          src/
            index.ts                ← CREATE: returns { status: "ok" }
        build-trigger/
          src/
            index.ts                ← CREATE: returns { status: "ok", staging_url: "https://staging.example.com/test" }
```

---

## Task 1 — Write failing tests for `input-router.ts`

- [ ] Create `packages/lambdas/webhook-handler/tests/input-router.test.ts`:

  ```typescript
  import { routeInputStep } from '../src/input-router';
  import { Session } from '@samsara-microsite/shared/src/types';

  const baseSession: Session = {
    pk: 'USER#U123',
    sk: 'SESSION#job-1',
    job_id: 'job-1',
    status: 'active',
    step: 'awaiting_account_name',
    slack_channel_id: 'D123',
    ttl: 9999999999,
  };

  describe('routeInputStep', () => {
    describe('awaiting_account_name', () => {
      it('stores account_name and advances step to awaiting_pdf', async () => {
        const result = await routeInputStep({
          session: { ...baseSession, step: 'awaiting_account_name' },
          event: { type: 'message', text: 'CHS Transportation' },
        });
        expect(result.sessionPatch).toMatchObject({
          account_name: 'CHS Transportation',
          step: 'awaiting_pdf',
        });
        expect(result.replyText).toMatch(/upload.*Account Plan PDF/i);
      });

      it('rejects empty account name', async () => {
        const result = await routeInputStep({
          session: { ...baseSession, step: 'awaiting_account_name' },
          event: { type: 'message', text: '   ' },
        });
        expect(result.sessionPatch).toBeNull();
        expect(result.replyText).toMatch(/provide.*account name/i);
      });

      it('rejects account name exceeding 200 chars', async () => {
        const result = await routeInputStep({
          session: { ...baseSession, step: 'awaiting_account_name' },
          event: { type: 'message', text: 'A'.repeat(201) },
        });
        expect(result.sessionPatch).toBeNull();
        expect(result.replyText).toMatch(/too long/i);
      });
    });

    describe('awaiting_pdf', () => {
      it('accepts a PDF file_shared event and advances step to awaiting_logo', async () => {
        const result = await routeInputStep({
          session: { ...baseSession, step: 'awaiting_pdf' },
          event: {
            type: 'message',
            files: [{ id: 'F123', mimetype: 'application/pdf', url_private_download: 'https://files.slack.com/test.pdf' }],
          },
        });
        expect(result.sessionPatch).toMatchObject({
          step: 'awaiting_logo',
          s3_pdf_key: expect.stringContaining('account-plan.pdf'),
        });
        expect(result.replyText).toMatch(/upload.*company logo.*PNG/i);
      });

      it('rejects non-PDF file and asks again without advancing step', async () => {
        const result = await routeInputStep({
          session: { ...baseSession, step: 'awaiting_pdf' },
          event: {
            type: 'message',
            files: [{ id: 'F456', mimetype: 'image/png', url_private_download: 'https://files.slack.com/logo.png' }],
          },
        });
        expect(result.sessionPatch).toBeNull();
        expect(result.replyText).toMatch(/PDF.*required/i);
      });

      it('prompts user if no file attached', async () => {
        const result = await routeInputStep({
          session: { ...baseSession, step: 'awaiting_pdf' },
          event: { type: 'message', text: 'here you go' },
        });
        expect(result.sessionPatch).toBeNull();
        expect(result.replyText).toMatch(/upload.*PDF/i);
      });
    });

    describe('awaiting_logo', () => {
      it('accepts a PNG file_shared event and advances step to awaiting_notes', async () => {
        const result = await routeInputStep({
          session: { ...baseSession, step: 'awaiting_logo' },
          event: {
            type: 'message',
            files: [{ id: 'F789', mimetype: 'image/png', url_private_download: 'https://files.slack.com/logo.png' }],
          },
        });
        expect(result.sessionPatch).toMatchObject({
          step: 'awaiting_notes',
          s3_logo_key: expect.stringContaining('logo.png'),
        });
        expect(result.replyText).toMatch(/special notes|focus areas/i);
      });

      it('rejects non-PNG file and asks again without advancing step', async () => {
        const result = await routeInputStep({
          session: { ...baseSession, step: 'awaiting_logo' },
          event: {
            type: 'message',
            files: [{ id: 'F999', mimetype: 'image/jpeg', url_private_download: 'https://files.slack.com/logo.jpg' }],
          },
        });
        expect(result.sessionPatch).toBeNull();
        expect(result.replyText).toMatch(/PNG.*required/i);
      });
    });

    describe('awaiting_notes', () => {
      it('stores notes and advances step to pipeline_running', async () => {
        const result = await routeInputStep({
          session: { ...baseSession, step: 'awaiting_notes' },
          event: { type: 'message', text: 'Focus on trailer utilization' },
        });
        expect(result.sessionPatch).toMatchObject({
          notes: 'Focus on trailer utilization',
          step: 'pipeline_running',
        });
        expect(result.replyText).toMatch(/Building your microsite/i);
        expect(result.triggerPipeline).toBe(true);
      });

      it('stores null for notes when user types "skip"', async () => {
        const result = await routeInputStep({
          session: { ...baseSession, step: 'awaiting_notes' },
          event: { type: 'message', text: 'skip' },
        });
        expect(result.sessionPatch).toMatchObject({
          notes: null,
          step: 'pipeline_running',
        });
        expect(result.triggerPipeline).toBe(true);
      });
    });

    describe('awaiting_exec_sponsor', () => {
      it('returns taskToken resume signal with provided name', async () => {
        const result = await routeInputStep({
          session: { ...baseSession, step: 'awaiting_exec_sponsor' },
          event: { type: 'message', text: 'Jane Smith' },
        });
        expect(result.resumeTaskToken).toBe(true);
        expect(result.sessionPatch).toMatchObject({ exec_sponsor_name: 'Jane Smith' });
      });
    });
  });
  ```

- [ ] Run tests — all must fail (modules not yet implemented):
  ```bash
  cd /Users/sebastian.ibanez/Documents/Microsites
  npx jest packages/lambdas/webhook-handler/tests/input-router.test.ts --no-coverage 2>&1 | tail -20
  # Expected: Cannot find module '../src/input-router'
  ```

---

## Task 2 — Implement `input-router.ts`

- [ ] Create `packages/lambdas/webhook-handler/src/input-router.ts`:

  ```typescript
  import type { Session } from '@samsara-microsite/shared/src/types';

  export type SlackEventPayload = {
    type: string;
    text?: string;
    files?: Array<{
      id: string;
      mimetype: string;
      url_private_download: string;
    }>;
  };

  export type InputRouterResult = {
    /** DynamoDB fields to patch onto the session, or null if no change (step stays, re-ask) */
    sessionPatch: Partial<Session> | null;
    /** Reply text to send back to the user */
    replyText: string;
    /** True if Lambda A should enqueue a pipeline trigger to SQS after patching session */
    triggerPipeline?: boolean;
    /** True if Lambda A should retrieve taskToken from DynamoDB and call sendTaskSuccess */
    resumeTaskToken?: boolean;
  };

  export async function routeInputStep(params: {
    session: Session;
    event: SlackEventPayload;
  }): Promise<InputRouterResult> {
    const { session, event } = params;

    switch (session.step) {
      case 'awaiting_account_name':
        return handleAccountName(event);

      case 'awaiting_pdf':
        return handlePdf(event, session.job_id);

      case 'awaiting_logo':
        return handleLogo(event, session.job_id);

      case 'awaiting_notes':
        return handleNotes(event);

      case 'awaiting_exec_sponsor':
        return handleExecSponsor(event);

      default:
        return {
          sessionPatch: null,
          replyText: "I'm still working on your microsite. I'll update you when it's ready.",
        };
    }
  }

  function handleAccountName(event: SlackEventPayload): InputRouterResult {
    const name = (event.text ?? '').trim();

    if (!name) {
      return {
        sessionPatch: null,
        replyText: "Please provide an account name to get started.",
      };
    }

    if (name.length > 200) {
      return {
        sessionPatch: null,
        replyText: "That account name is too long (max 200 characters). Please try again.",
      };
    }

    return {
      sessionPatch: { account_name: name, step: 'awaiting_pdf' },
      replyText: "Got it. Please upload the Account Plan PDF.",
    };
  }

  function handlePdf(event: SlackEventPayload, jobId: string): InputRouterResult {
    const file = event.files?.[0];

    if (!file) {
      return {
        sessionPatch: null,
        replyText: "Please upload the Account Plan PDF to continue.",
      };
    }

    if (file.mimetype !== 'application/pdf') {
      return {
        sessionPatch: null,
        replyText: "A PDF file is required. Please upload the account plan as a .pdf file.",
      };
    }

    return {
      sessionPatch: {
        step: 'awaiting_logo',
        s3_pdf_key: `uploads/${jobId}/account-plan.pdf`,
        slack_pdf_file_id: file.id,
        slack_pdf_url: file.url_private_download,
      },
      replyText: "Thanks. Now upload the company logo as a PNG.",
    };
  }

  function handleLogo(event: SlackEventPayload, jobId: string): InputRouterResult {
    const file = event.files?.[0];

    if (!file) {
      return {
        sessionPatch: null,
        replyText: "Please upload the company logo as a PNG to continue.",
      };
    }

    if (file.mimetype !== 'image/png') {
      return {
        sessionPatch: null,
        replyText: "A PNG file is required for the logo. Please upload a .png file.",
      };
    }

    return {
      sessionPatch: {
        step: 'awaiting_notes',
        s3_logo_key: `uploads/${jobId}/logo.png`,
        slack_logo_file_id: file.id,
        slack_logo_url: file.url_private_download,
      },
      replyText: 'Any special notes or focus areas? (or type "skip")',
    };
  }

  function handleNotes(event: SlackEventPayload): InputRouterResult {
    const text = (event.text ?? '').trim();
    const notes = text.toLowerCase() === 'skip' ? null : text;

    return {
      sessionPatch: {
        notes,
        step: 'pipeline_running',
      },
      replyText: "Perfect. Building your microsite... I'll keep you updated as each step completes.",
      triggerPipeline: true,
    };
  }

  function handleExecSponsor(event: SlackEventPayload): InputRouterResult {
    const name = (event.text ?? '').trim();

    return {
      sessionPatch: { exec_sponsor_name: name },
      resumeTaskToken: true,
      replyText: `Got it — using ${name} as the exec sponsor.`,
    };
  }
  ```

---

## Task 3 — Pass `input-router` tests

- [ ] Run tests — all must pass:
  ```bash
  cd /Users/sebastian.ibanez/Documents/Microsites
  npx jest packages/lambdas/webhook-handler/tests/input-router.test.ts --no-coverage 2>&1 | tail -20
  # Expected: PASS packages/lambdas/webhook-handler/tests/input-router.test.ts
  #           Tests: 10 passed, 10 total
  ```

- [ ] If any test fails, fix the implementation before proceeding. Do not move to Task 4 until all 10 tests are green.

---

## Task 4 — Write failing tests for S3 file download + upload

- [ ] Create `packages/lambdas/pipeline/collect-inputs/tests/index.test.ts`:

  ```typescript
  import { mockClient } from 'aws-sdk-client-mock';
  import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
  import { SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';
  import nock from 'nock';
  import { handleCollectInputs } from '../src/index';

  const s3Mock = mockClient(S3Client);
  const sfnMock = mockClient(SFNClient);

  beforeEach(() => {
    s3Mock.reset();
    sfnMock.reset();
    nock.cleanAll();
    process.env.S3_BUCKET = 'microsite-uploads-test';
    process.env.SFN_ARN = 'arn:aws:states:us-east-1:123456789012:stateMachine:microsite-pipeline';
    process.env.SLACK_BOT_TOKEN = 'xoxb-test-token';
  });

  describe('handleCollectInputs', () => {
    it('downloads PDF from Slack, uploads to S3, returns s3Key', async () => {
      // Mock Slack file download
      nock('https://files.slack.com')
        .get('/test-account-plan.pdf')
        .matchHeader('authorization', 'Bearer xoxb-test-token')
        .reply(200, Buffer.from('%PDF-1.4 test content'), { 'content-type': 'application/pdf' });

      s3Mock.on(PutObjectCommand).resolves({});

      const result = await handleCollectInputs({
        action: 'upload_pdf',
        job_id: 'job-abc',
        slack_file_url: 'https://files.slack.com/test-account-plan.pdf',
        expected_s3_key: 'uploads/job-abc/account-plan.pdf',
      });

      expect(result.s3Key).toBe('uploads/job-abc/account-plan.pdf');

      const putCall = s3Mock.commandCalls(PutObjectCommand)[0];
      expect(putCall.args[0].input).toMatchObject({
        Bucket: 'microsite-uploads-test',
        Key: 'uploads/job-abc/account-plan.pdf',
        ContentType: 'application/pdf',
      });
    });

    it('downloads PNG logo from Slack, uploads to S3, returns s3Key', async () => {
      nock('https://files.slack.com')
        .get('/test-logo.png')
        .matchHeader('authorization', 'Bearer xoxb-test-token')
        .reply(200, Buffer.from('PNG content'), { 'content-type': 'image/png' });

      s3Mock.on(PutObjectCommand).resolves({});

      const result = await handleCollectInputs({
        action: 'upload_logo',
        job_id: 'job-abc',
        slack_file_url: 'https://files.slack.com/test-logo.png',
        expected_s3_key: 'uploads/job-abc/logo.png',
      });

      expect(result.s3Key).toBe('uploads/job-abc/logo.png');
      const putCall = s3Mock.commandCalls(PutObjectCommand)[0];
      expect(putCall.args[0].input.ContentType).toBe('image/png');
    });

    it('starts Step Functions execution with full session context', async () => {
      sfnMock.on(StartExecutionCommand).resolves({
        executionArn: 'arn:aws:states:us-east-1:123456789012:execution:microsite-pipeline:job-abc',
        startDate: new Date(),
      });

      const session = {
        job_id: 'job-abc',
        account_name: 'CHS Transportation',
        s3_pdf_key: 'uploads/job-abc/account-plan.pdf',
        s3_logo_key: 'uploads/job-abc/logo.png',
        notes: 'Focus on trailer utilization',
        slack_channel_id: 'D123',
        slack_user_id: 'U123',
      };

      const result = await handleCollectInputs({
        action: 'start_pipeline',
        session,
      });

      expect(result.executionArn).toMatch(/execution.*job-abc/);

      const sfnCall = sfnMock.commandCalls(StartExecutionCommand)[0];
      expect(sfnCall.args[0].input).toMatchObject({
        stateMachineArn: process.env.SFN_ARN,
        name: 'job-abc',
      });
      const inputPayload = JSON.parse(sfnCall.args[0].input.input!);
      expect(inputPayload).toMatchObject({
        job_id: 'job-abc',
        account_name: 'CHS Transportation',
        slack_channel_id: 'D123',
      });
    });

    it('throws if Slack file download returns non-200', async () => {
      nock('https://files.slack.com')
        .get('/missing.pdf')
        .reply(403, 'Forbidden');

      await expect(
        handleCollectInputs({
          action: 'upload_pdf',
          job_id: 'job-abc',
          slack_file_url: 'https://files.slack.com/missing.pdf',
          expected_s3_key: 'uploads/job-abc/account-plan.pdf',
        })
      ).rejects.toThrow(/Failed to download.*403/);
    });
  });
  ```

- [ ] Run tests — all must fail (module not yet implemented):
  ```bash
  cd /Users/sebastian.ibanez/Documents/Microsites
  npx jest packages/lambdas/pipeline/collect-inputs/tests/index.test.ts --no-coverage 2>&1 | tail -20
  # Expected: Cannot find module '../src/index'
  ```

---

## Task 5 — Implement file download + S3 upload in `collect-inputs/src/index.ts`

- [ ] Create `packages/lambdas/pipeline/collect-inputs/src/index.ts`:

  ```typescript
  import * as https from 'https';
  import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
  import { SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';

  const s3 = new S3Client({});
  const sfn = new SFNClient({});

  type UploadAction = {
    action: 'upload_pdf' | 'upload_logo';
    job_id: string;
    slack_file_url: string;
    expected_s3_key: string;
  };

  type StartPipelineAction = {
    action: 'start_pipeline';
    session: {
      job_id: string;
      account_name: string;
      s3_pdf_key: string;
      s3_logo_key: string;
      notes: string | null;
      slack_channel_id: string;
      slack_user_id: string;
    };
  };

  type CollectInputsInput = UploadAction | StartPipelineAction;

  type CollectInputsResult =
    | { s3Key: string }
    | { executionArn: string };

  export async function handleCollectInputs(input: CollectInputsInput): Promise<CollectInputsResult> {
    if (input.action === 'start_pipeline') {
      return startPipeline(input);
    }
    return uploadFile(input);
  }

  async function uploadFile(input: UploadAction): Promise<{ s3Key: string }> {
    const { slack_file_url, expected_s3_key, action } = input;
    const contentType = action === 'upload_pdf' ? 'application/pdf' : 'image/png';
    const bucket = process.env.S3_BUCKET!;
    const botToken = process.env.SLACK_BOT_TOKEN!;

    const fileBuffer = await downloadFromSlack(slack_file_url, botToken);

    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: expected_s3_key,
        Body: fileBuffer,
        ContentType: contentType,
      })
    );

    return { s3Key: expected_s3_key };
  }

  function downloadFromSlack(url: string, botToken: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const parsedUrl = new URL(url);
      const options = {
        hostname: parsedUrl.hostname,
        path: parsedUrl.pathname + parsedUrl.search,
        headers: { Authorization: `Bearer ${botToken}` },
      };

      https.get(options, (res) => {
        if (res.statusCode !== 200) {
          reject(new Error(`Failed to download file from Slack: ${res.statusCode}`));
          res.resume();
          return;
        }

        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      }).on('error', reject);
    });
  }

  async function startPipeline(input: StartPipelineAction): Promise<{ executionArn: string }> {
    const { session } = input;
    const sfnArn = process.env.SFN_ARN!;

    const result = await sfn.send(
      new StartExecutionCommand({
        stateMachineArn: sfnArn,
        name: session.job_id,
        input: JSON.stringify({
          job_id: session.job_id,
          account_name: session.account_name,
          s3_pdf_key: session.s3_pdf_key,
          s3_logo_key: session.s3_logo_key,
          notes: session.notes,
          slack_channel_id: session.slack_channel_id,
          slack_user_id: session.slack_user_id,
        }),
      })
    );

    return { executionArn: result.executionArn! };
  }

  // Lambda handler entry point (called by SQS trigger via Lambda C after all inputs collected)
  export const handler = async (event: { session: StartPipelineAction['session'] }) => {
    return startPipeline({ action: 'start_pipeline', session: event.session });
  };
  ```

---

## Task 6 — Pass file handling tests

- [ ] Install test dependencies if not already present:
  ```bash
  cd /Users/sebastian.ibanez/Documents/Microsites/packages/lambdas/pipeline/collect-inputs
  npm install --save-dev aws-sdk-client-mock nock @types/nock 2>&1 | tail -5
  ```

- [ ] Run tests — all must pass:
  ```bash
  cd /Users/sebastian.ibanez/Documents/Microsites
  npx jest packages/lambdas/pipeline/collect-inputs/tests/index.test.ts --no-coverage 2>&1 | tail -20
  # Expected: PASS packages/lambdas/pipeline/collect-inputs/tests/index.test.ts
  #           Tests: 4 passed, 4 total
  ```

- [ ] If any test fails, fix the implementation. Do not proceed to Task 7 until all 4 tests are green.

---

## Task 7 — Update Step Functions ASL with full state machine

- [ ] Replace (or create) `packages/cdk/lib/constructs/pipeline-state-machine.ts` with the full ASL definition and CDK construct:

  ```typescript
  import * as cdk from 'aws-cdk-lib';
  import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
  import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
  import * as lambda from 'aws-cdk-lib/aws-lambda';
  import { Construct } from 'constructs';

  export interface PipelineStateMachineProps {
    intelligenceLambda: lambda.IFunction;
    assetResolutionLambda: lambda.IFunction;
    copyGenerationLambda: lambda.IFunction;
    imageSelectionLambda: lambda.IFunction;
    buildTriggerLambda: lambda.IFunction;
    notifyLambda: lambda.IFunction;
    errorNotifyLambda: lambda.IFunction;
    /** The TeamResolution Lambda that uses waitForTaskToken */
    teamResolutionLambda: lambda.IFunction;
  }

  export class PipelineStateMachine extends Construct {
    public readonly stateMachine: sfn.StateMachine;

    constructor(scope: Construct, id: string, props: PipelineStateMachineProps) {
      super(scope, id);

      // ── Error handler (Catch target) ──────────────────────────────────────
      const handleError = new tasks.LambdaInvoke(this, 'HandleError', {
        lambdaFunction: props.errorNotifyLambda,
        payload: sfn.TaskInput.fromObject({
          'error.$': '$.error',
          'cause.$': '$.cause',
          'input.$': '$$.Execution.Input',
        }),
        resultPath: sfn.JsonPath.DISCARD,
      });

      const catchConfig: sfn.CatchProps = {
        errors: ['States.ALL'],
        resultPath: '$.error',
        next: handleError,
      };

      // ── StartPipeline (Pass — validates initial input shape) ──────────────
      const startPipeline = new sfn.Pass(this, 'StartPipeline', {
        comment: 'Input validated by Lambda A before SFN starts. Pass through.',
      });

      // ── Intelligence parallel ─────────────────────────────────────────────
      const accountPlanAnalysis = new tasks.LambdaInvoke(this, 'AccountPlanAnalysis', {
        lambdaFunction: props.intelligenceLambda,
        payload: sfn.TaskInput.fromObject({
          phase: 'account_plan_analysis',
          'input.$': '$',
        }),
        resultPath: '$.account_plan_result',
        retryOnServiceExceptions: true,
      }).addCatch(handleError, { errors: ['States.ALL'], resultPath: '$.error' });

      const webResearchAndSamsaraGPT = new tasks.LambdaInvoke(this, 'WebResearchAndSamsaraGPT', {
        lambdaFunction: props.intelligenceLambda,
        payload: sfn.TaskInput.fromObject({
          phase: 'web_research_and_samsaragpt',
          'input.$': '$',
        }),
        resultPath: '$.web_research_result',
        retryOnServiceExceptions: true,
      }).addCatch(handleError, { errors: ['States.ALL'], resultPath: '$.error' });

      const intelligenceParallel = new sfn.Parallel(this, 'IntelligencePipeline', {
        resultPath: '$.intelligence_results',
      })
        .branch(accountPlanAnalysis)
        .branch(webResearchAndSamsaraGPT)
        .addCatch(handleError, { errors: ['States.ALL'], resultPath: '$.error' });

      // ── Company Report (after parallel intelligence) ──────────────────────
      const companyReport = new tasks.LambdaInvoke(this, 'CompanyReport', {
        lambdaFunction: props.intelligenceLambda,
        payload: sfn.TaskInput.fromObject({
          phase: 'company_report',
          'input.$': '$',
        }),
        resultPath: '$.company_report',
        retryOnServiceExceptions: true,
      }).addCatch(handleError, { errors: ['States.ALL'], resultPath: '$.error' });

      // ── Asset Resolution parallel ─────────────────────────────────────────
      // 3a: TeamResolution uses waitForTaskToken
      const teamResolution = new tasks.LambdaInvoke(this, 'TeamResolution', {
        lambdaFunction: props.teamResolutionLambda,
        integrationPattern: sfn.IntegrationPattern.WAIT_FOR_TASK_TOKEN,
        payload: sfn.TaskInput.fromObject({
          'taskToken.$': '$$.Task.Token',
          'input.$': '$',
        }),
        heartbeat: cdk.Duration.seconds(600),
        resultPath: '$.team_result',
      }).addCatch(handleError, { errors: ['States.ALL'], resultPath: '$.error' });

      const heroImage = new tasks.LambdaInvoke(this, 'HeroImage', {
        lambdaFunction: props.assetResolutionLambda,
        payload: sfn.TaskInput.fromObject({ phase: 'hero_image', 'input.$': '$' }),
        resultPath: '$.hero_image_result',
        retryOnServiceExceptions: true,
      }).addCatch(handleError, { errors: ['States.ALL'], resultPath: '$.error' });

      const execQuote = new tasks.LambdaInvoke(this, 'ExecQuote', {
        lambdaFunction: props.assetResolutionLambda,
        payload: sfn.TaskInput.fromObject({ phase: 'exec_quote', 'input.$': '$' }),
        resultPath: '$.exec_quote_result',
        retryOnServiceExceptions: true,
      }).addCatch(handleError, { errors: ['States.ALL'], resultPath: '$.error' });

      const customerQuote = new tasks.LambdaInvoke(this, 'CustomerQuote', {
        lambdaFunction: props.assetResolutionLambda,
        payload: sfn.TaskInput.fromObject({ phase: 'customer_quote', 'input.$': '$' }),
        resultPath: '$.customer_quote_result',
        retryOnServiceExceptions: true,
      }).addCatch(handleError, { errors: ['States.ALL'], resultPath: '$.error' });

      const caseStudies = new tasks.LambdaInvoke(this, 'CaseStudies', {
        lambdaFunction: props.assetResolutionLambda,
        payload: sfn.TaskInput.fromObject({ phase: 'case_studies', 'input.$': '$' }),
        resultPath: '$.case_studies_result',
        retryOnServiceExceptions: true,
      }).addCatch(handleError, { errors: ['States.ALL'], resultPath: '$.error' });

      const logoCompositing = new tasks.LambdaInvoke(this, 'LogoCompositing', {
        lambdaFunction: props.assetResolutionLambda,
        payload: sfn.TaskInput.fromObject({ phase: 'logo_compositing', 'input.$': '$' }),
        resultPath: '$.logo_result',
        retryOnServiceExceptions: true,
      }).addCatch(handleError, { errors: ['States.ALL'], resultPath: '$.error' });

      const assetResolutionParallel = new sfn.Parallel(this, 'AssetResolution', {
        resultPath: '$.asset_results',
      })
        .branch(teamResolution)
        .branch(heroImage)
        .branch(execQuote)
        .branch(customerQuote)
        .branch(caseStudies)
        .branch(logoCompositing)
        .addCatch(handleError, { errors: ['States.ALL'], resultPath: '$.error' });

      // ── Copy Generation (sequential 9-section loop — implemented Phase 7) ─
      const copyGeneration = new tasks.LambdaInvoke(this, 'CopyGeneration', {
        lambdaFunction: props.copyGenerationLambda,
        payload: sfn.TaskInput.fromObject({ 'input.$': '$' }),
        resultPath: '$.copy_result',
        retryOnServiceExceptions: true,
      }).addCatch(handleError, { errors: ['States.ALL'], resultPath: '$.error' });

      // ── Image Selection (coordinated single-pass — implemented Phase 6) ───
      const imageSelection = new tasks.LambdaInvoke(this, 'ImageSelection', {
        lambdaFunction: props.imageSelectionLambda,
        payload: sfn.TaskInput.fromObject({ 'input.$': '$' }),
        resultPath: '$.image_selection_result',
        retryOnServiceExceptions: true,
      }).addCatch(handleError, { errors: ['States.ALL'], resultPath: '$.error' });

      // ── JSON Assembly + Build Trigger (implemented Phase 9) ───────────────
      const jsonAssembly = new tasks.LambdaInvoke(this, 'JSONAssembly', {
        lambdaFunction: props.buildTriggerLambda,
        payload: sfn.TaskInput.fromObject({ 'input.$': '$' }),
        resultPath: '$.build_result',
        retryOnServiceExceptions: true,
      }).addCatch(handleError, { errors: ['States.ALL'], resultPath: '$.error' });

      // ── Notify User ───────────────────────────────────────────────────────
      const notifyUser = new tasks.LambdaInvoke(this, 'NotifyUser', {
        lambdaFunction: props.notifyLambda,
        payload: sfn.TaskInput.fromObject({
          'staging_url.$': '$.build_result.Payload.staging_url',
          'input.$': '$$.Execution.Input',
        }),
        resultPath: sfn.JsonPath.DISCARD,
      });

      // ── Chain ─────────────────────────────────────────────────────────────
      const definition = startPipeline
        .next(intelligenceParallel)
        .next(companyReport)
        .next(assetResolutionParallel)
        .next(copyGeneration)
        .next(imageSelection)
        .next(jsonAssembly)
        .next(notifyUser);

      this.stateMachine = new sfn.StateMachine(this, 'PipelineStateMachine', {
        definitionBody: sfn.DefinitionBody.fromChainable(definition),
        stateMachineType: sfn.StateMachineType.STANDARD,
        timeout: cdk.Duration.hours(2),
        tracingEnabled: true,
        logs: {
          level: sfn.LogLevel.ALL,
          includeExecutionData: true,
          destination: new cdk.aws_logs.LogGroup(this, 'SFNLogGroup', {
            logGroupName: '/microsite-agent/pipeline',
            retention: cdk.aws_logs.RetentionDays.TWO_WEEKS,
            removalPolicy: cdk.RemovalPolicy.DESTROY,
          }),
        },
      });
    }
  }
  ```

---

## Task 8 — Update CDK stack to wire stub Lambdas

- [ ] Create stub Lambda files. Each is identical except `build-trigger` includes a `staging_url`:

  **`packages/lambdas/pipeline/stubs/intelligence/src/index.ts`:**
  ```typescript
  export const handler = async () => ({ status: 'ok' });
  ```

  **`packages/lambdas/pipeline/stubs/asset-resolution/src/index.ts`:**
  ```typescript
  export const handler = async () => ({ status: 'ok' });
  ```

  **`packages/lambdas/pipeline/stubs/copy-generation/src/index.ts`:**
  ```typescript
  export const handler = async () => ({ status: 'ok' });
  ```

  **`packages/lambdas/pipeline/stubs/image-selection/src/index.ts`:**
  ```typescript
  export const handler = async () => ({ status: 'ok' });
  ```

  **`packages/lambdas/pipeline/stubs/build-trigger/src/index.ts`:**
  ```typescript
  export const handler = async () => ({
    status: 'ok',
    staging_url: 'https://staging.example.com/test',
  });
  ```

- [ ] Modify `packages/cdk/lib/microsite-agent-stack.ts` to add stub Lambda definitions and wire them into `PipelineStateMachine`. Add after the existing Lambda definitions:

  ```typescript
  // ── Pipeline stub Lambdas (Phase 4 — replaced in later phases) ──────────

  const intelligenceStubFn = new lambda.Function(this, 'IntelligenceStub', {
    functionName: 'microsite-pipeline-intelligence',
    runtime: lambda.Runtime.NODEJS_20_X,
    handler: 'index.handler',
    code: lambda.Code.fromAsset('../../packages/lambdas/pipeline/stubs/intelligence/src'),
    timeout: cdk.Duration.seconds(30),
  });

  const assetResolutionStubFn = new lambda.Function(this, 'AssetResolutionStub', {
    functionName: 'microsite-pipeline-asset-resolution',
    runtime: lambda.Runtime.NODEJS_20_X,
    handler: 'index.handler',
    code: lambda.Code.fromAsset('../../packages/lambdas/pipeline/stubs/asset-resolution/src'),
    timeout: cdk.Duration.seconds(30),
  });

  const copyGenerationStubFn = new lambda.Function(this, 'CopyGenerationStub', {
    functionName: 'microsite-pipeline-copy-generation',
    runtime: lambda.Runtime.NODEJS_20_X,
    handler: 'index.handler',
    code: lambda.Code.fromAsset('../../packages/lambdas/pipeline/stubs/copy-generation/src'),
    timeout: cdk.Duration.seconds(30),
  });

  const imageSelectionStubFn = new lambda.Function(this, 'ImageSelectionStub', {
    functionName: 'microsite-pipeline-image-selection',
    runtime: lambda.Runtime.NODEJS_20_X,
    handler: 'index.handler',
    code: lambda.Code.fromAsset('../../packages/lambdas/pipeline/stubs/image-selection/src'),
    timeout: cdk.Duration.seconds(30),
  });

  const buildTriggerStubFn = new lambda.Function(this, 'BuildTriggerStub', {
    functionName: 'microsite-pipeline-build-trigger',
    runtime: lambda.Runtime.NODEJS_20_X,
    handler: 'index.handler',
    code: lambda.Code.fromAsset('../../packages/lambdas/pipeline/stubs/build-trigger/src'),
    timeout: cdk.Duration.seconds(30),
  });

  // notifyFn and errorNotifyFn should already exist from Phase 2 (Lambda A handles DM replies).
  // If not, create minimal stubs here and replace in Phase 9.
  const notifyStubFn = new lambda.Function(this, 'NotifyStub', {
    functionName: 'microsite-pipeline-notify',
    runtime: lambda.Runtime.NODEJS_20_X,
    handler: 'index.handler',
    code: lambda.Code.fromInline(`exports.handler = async (e) => { console.log(JSON.stringify(e)); return { status: 'ok' }; }`),
    timeout: cdk.Duration.seconds(10),
  });

  const errorNotifyStubFn = new lambda.Function(this, 'ErrorNotifyStub', {
    functionName: 'microsite-pipeline-error-notify',
    runtime: lambda.Runtime.NODEJS_20_X,
    handler: 'index.handler',
    code: lambda.Code.fromInline(`exports.handler = async (e) => { console.error(JSON.stringify(e)); return { status: 'error_logged' }; }`),
    timeout: cdk.Duration.seconds(10),
  });

  // TeamResolution stub — immediately sends task success back (simulates no waitForTaskToken pause)
  const teamResolutionStubFn = new lambda.Function(this, 'TeamResolutionStub', {
    functionName: 'microsite-pipeline-team-resolution',
    runtime: lambda.Runtime.NODEJS_20_X,
    handler: 'index.handler',
    // Stub auto-calls sendTaskSuccess so pipeline doesn't hang waiting for human input
    code: lambda.Code.fromInline(`
      const { SFNClient, SendTaskSuccessCommand } = require('@aws-sdk/client-sfn');
      const sfn = new SFNClient({});
      exports.handler = async (event) => {
        await sfn.send(new SendTaskSuccessCommand({
          taskToken: event.taskToken,
          output: JSON.stringify({ status: 'ok', team: [] }),
        }));
      };
    `),
    timeout: cdk.Duration.seconds(30),
  });

  // Grant SFN permission to call sendTaskSuccess
  teamResolutionStubFn.addToRolePolicy(new iam.PolicyStatement({
    actions: ['states:SendTaskSuccess'],
    resources: ['*'],
  }));

  // ── State Machine ────────────────────────────────────────────────────────
  const { stateMachine } = new PipelineStateMachine(this, 'Pipeline', {
    intelligenceLambda: intelligenceStubFn,
    assetResolutionLambda: assetResolutionStubFn,
    copyGenerationLambda: copyGenerationStubFn,
    imageSelectionLambda: imageSelectionStubFn,
    buildTriggerLambda: buildTriggerStubFn,
    notifyLambda: notifyStubFn,
    errorNotifyLambda: errorNotifyStubFn,
    teamResolutionLambda: teamResolutionStubFn,
  });

  // Grant Lambda C (sfn-trigger) permission to start executions
  stateMachine.grantStartExecution(sfnTriggerFn);

  // Expose ARN as env var on Lambda C
  sfnTriggerFn.addEnvironment('SFN_ARN', stateMachine.stateMachineArn);
  ```

- [ ] Verify CDK synthesizes without errors:
  ```bash
  cd /Users/sebastian.ibanez/Documents/Microsites/packages/cdk
  npx cdk synth 2>&1 | tail -30
  # Expected: no error lines; outputs CloudFormation template to stdout or cdk.out/
  ```

---

## Task 8b — Update webhook handler to use `input-router`

- [ ] Modify `packages/lambdas/webhook-handler/src/index.ts` to add step routing.

  In the main event handler, after the allowlist check and before enqueuing a new job, add step routing for users with an active session. The key change: check `session.step` before deciding to create a new session vs. route to an existing step:

  ```typescript
  // ADD this import at the top
  import { routeInputStep } from './input-router';
  import { uploadFileToS3 } from './s3-uploader'; // helper for file download+upload
  ```

  In the message handler body, after retrieving the active session:

  ```typescript
  // If user has an active session, route to the appropriate input step
  if (activeSession && activeSession.step !== 'pipeline_running') {
    const routeResult = await routeInputStep({ session: activeSession, event: slackEvent });

    // If router returned a valid patch, apply it to session
    if (routeResult.sessionPatch) {
      // For file steps, actually download + upload before patching step
      if (
        (activeSession.step === 'awaiting_pdf' || activeSession.step === 'awaiting_logo') &&
        slackEvent.files?.length
      ) {
        const file = slackEvent.files[0];
        const s3Key = routeResult.sessionPatch.s3_pdf_key ?? routeResult.sessionPatch.s3_logo_key;
        if (s3Key) {
          await uploadFileToS3({
            slackFileUrl: file.url_private_download,
            s3Key,
            contentType: file.mimetype,
            botToken: secrets.bot_token,
          });
        }
      }

      await updateSession(activeSession.pk, activeSession.sk, routeResult.sessionPatch);

      if (routeResult.triggerPipeline) {
        // Enqueue pipeline start to SQS → Lambda C → Step Functions
        await enqueuePipelineTrigger({ jobId: activeSession.job_id, userId: slackUserId });
      }

      if (routeResult.resumeTaskToken) {
        // Retrieve taskToken from DynamoDB and resume Step Functions
        const taskToken = await getTaskToken(activeSession.pk);
        await sfnClient.send(new SendTaskSuccessCommand({
          taskToken,
          output: JSON.stringify({ exec_sponsor_name: routeResult.sessionPatch.exec_sponsor_name }),
        }));
      }
    }

    await slackClient.chat.postMessage({
      channel: activeSession.slack_channel_id,
      text: routeResult.replyText,
    });

    return { statusCode: 200, body: '' };
  }
  ```

- [ ] Create `packages/lambdas/webhook-handler/src/s3-uploader.ts` as a thin wrapper used by the webhook handler:

  ```typescript
  import * as https from 'https';
  import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';

  const s3 = new S3Client({});

  export async function uploadFileToS3(params: {
    slackFileUrl: string;
    s3Key: string;
    contentType: string;
    botToken: string;
  }): Promise<void> {
    const { slackFileUrl, s3Key, contentType, botToken } = params;
    const bucket = process.env.S3_BUCKET!;

    const buffer = await downloadFromSlack(slackFileUrl, botToken);

    await s3.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: s3Key,
        Body: buffer,
        ContentType: contentType,
      })
    );
  }

  function downloadFromSlack(url: string, botToken: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const parsedUrl = new URL(url);
      const options = {
        hostname: parsedUrl.hostname,
        path: parsedUrl.pathname + parsedUrl.search,
        headers: { Authorization: `Bearer ${botToken}` },
      };

      https.get(options, (res) => {
        if (res.statusCode !== 200) {
          reject(new Error(`Slack file download failed: HTTP ${res.statusCode}`));
          res.resume();
          return;
        }
        const chunks: Buffer[] = [];
        res.on('data', (c: Buffer) => chunks.push(c));
        res.on('end', () => resolve(Buffer.concat(chunks)));
        res.on('error', reject);
      }).on('error', reject);
    });
  }
  ```

---

## Task 9 — Deploy updated CDK stack

- [ ] Build all Lambda packages:
  ```bash
  cd /Users/sebastian.ibanez/Documents/Microsites
  npm run build --workspaces 2>&1 | tail -20
  # Expected: each package builds without TypeScript errors
  ```

- [ ] Deploy:
  ```bash
  cd /Users/sebastian.ibanez/Documents/Microsites/packages/cdk
  npx cdk deploy MicrositeAgentStack --require-approval never 2>&1 | tail -30
  # Expected:
  #  ✅  MicrositeAgentStack
  #  Stack ARN: arn:aws:cloudformation:...
  ```

- [ ] Verify all stub Lambdas deployed:
  ```bash
  aws lambda list-functions --query "Functions[?starts_with(FunctionName, 'microsite-pipeline')].FunctionName" --output table
  # Expected table with 8 rows:
  # microsite-pipeline-intelligence
  # microsite-pipeline-asset-resolution
  # microsite-pipeline-copy-generation
  # microsite-pipeline-image-selection
  # microsite-pipeline-build-trigger
  # microsite-pipeline-notify
  # microsite-pipeline-error-notify
  # microsite-pipeline-team-resolution
  ```

- [ ] Verify Step Functions state machine deployed:
  ```bash
  aws stepfunctions list-state-machines --query "stateMachines[?contains(name, 'microsite')].{name:name,type:type}" --output table
  # Expected:
  # microsite-pipeline  STANDARD
  ```

---

## Task 10 — End-to-end test

- [ ] Open a Slack DM with the bot and run through the full input collection flow:

  ```
  Step 1 — Trigger conversation:
    Send: "new site"
    Expected bot reply: "Ready to build your microsite. What's the account name?"

  Step 2 — Account name:
    Send: "E2E Test Corp"
    Expected bot reply: "Got it. Please upload the Account Plan PDF."

  Step 3 — PDF upload:
    Upload any valid .pdf file
    Expected bot reply: "Thanks. Now upload the company logo as a PNG."

  Step 4 — Logo upload:
    Upload any valid .png file
    Expected bot reply: "Any special notes or focus areas? (or type "skip")"

  Step 5 — Notes:
    Send: "skip"
    Expected bot reply: "Perfect. Building your microsite... I'll keep you updated as each step completes."
  ```

- [ ] Verify S3 files uploaded:
  ```bash
  JOB_ID=$(aws dynamodb scan --table-name microsite-sessions \
    --filter-expression "#s = :active" \
    --expression-attribute-names '{"#s": "status"}' \
    --expression-attribute-values '{":active": {"S": "pipeline_running"}}' \
    --query "Items[0].job_id.S" --output text)

  echo "Job ID: $JOB_ID"

  aws s3 ls s3://<your-bucket-name>/uploads/$JOB_ID/
  # Expected:
  # account-plan.pdf
  # logo.png
  ```

- [ ] Verify Step Functions execution started and completed:
  ```bash
  aws stepfunctions list-executions \
    --state-machine-arn $(aws stepfunctions list-state-machines \
      --query "stateMachines[?contains(name,'microsite')].stateMachineArn" \
      --output text) \
    --query "executions[0].{status:status,name:name,startDate:startDate}" \
    --output table
  # Expected:
  # status: SUCCEEDED
  # name: <job_id>
  ```

- [ ] Confirm no errors in Lambda A CloudWatch logs:
  ```bash
  aws logs tail /aws/lambda/microsite-webhook-handler --since 10m --format short 2>&1 | grep -i error | head -5
  # Expected: no output (no errors)
  ```

---

## Task 11 — Commit

- [ ] Stage all changed and new files:
  ```bash
  cd /Users/sebastian.ibanez/Documents/Microsites
  git add \
    packages/cdk/lib/constructs/pipeline-state-machine.ts \
    packages/cdk/lib/microsite-agent-stack.ts \
    packages/lambdas/webhook-handler/src/index.ts \
    packages/lambdas/webhook-handler/src/input-router.ts \
    packages/lambdas/webhook-handler/src/s3-uploader.ts \
    packages/lambdas/webhook-handler/tests/input-router.test.ts \
    packages/lambdas/pipeline/collect-inputs/src/index.ts \
    packages/lambdas/pipeline/collect-inputs/tests/index.test.ts \
    packages/lambdas/pipeline/stubs/
  ```

- [ ] Commit:
  ```bash
  git commit -m "$(cat <<'EOF'
  feat(phase-4): input collection conversation + Step Functions pipeline skeleton

  Implements the full Slack input collection flow (account name → PDF → logo → notes)
  via session step routing in Lambda A. Adds full Step Functions STANDARD state machine
  with all pipeline states wired to stub Lambdas that return success — unblocking
  end-to-end flow testing before real implementations land in phases 5-9.

  Co-Authored-By: Claude Sonnet 4.6 <noreply@anthropic.com>
  EOF
  )"
  ```

- [ ] Verify commit:
  ```bash
  git log --oneline -3
  # Expected: most recent commit starts with "feat(phase-4):"
  ```

---

## Acceptance Criteria

All of the following must be true before Phase 4 is considered complete:

- [ ] `input-router.test.ts` — 10 tests passing
- [ ] `collect-inputs/tests/index.test.ts` — 4 tests passing
- [ ] CDK synth produces no errors
- [ ] CDK deploy succeeds with 8 pipeline Lambdas + 1 state machine
- [ ] End-to-end Slack flow completes: account name → PDF → logo → notes → "Building your microsite…"
- [ ] S3 contains `account-plan.pdf` and `logo.png` under `uploads/<job_id>/`
- [ ] Step Functions execution `SUCCEEDED` (all stubs returned success)
- [ ] No errors in Lambda A CloudWatch logs during the E2E run
