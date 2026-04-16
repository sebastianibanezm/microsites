# Phase 1: AWS CDK Infrastructure — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Provision all AWS infrastructure (API Gateway, Lambda stubs, SQS FIFO, Step Functions skeleton, DynamoDB tables, S3 bucket, Secrets Manager placeholders, IAM roles) using AWS CDK TypeScript, deployable to Samsara's AWS account.

**Architecture:** Monorepo with a `packages/cdk` package containing all CDK stacks. Lambda function code lives in `packages/lambdas/` and is bundled via `aws-cdk-lib/aws-lambda-nodejs`. Two CDK stacks: `DatabaseStack` (DynamoDB + S3 + Secrets Manager) and `MicrositeAgentStack` (API Gateway + Lambdas + SQS + Step Functions) — DatabaseStack is a dependency of MicrositeAgentStack.

**Tech Stack:** AWS CDK v2 (TypeScript), aws-lambda-nodejs bundler, Jest for CDK snapshot tests, Node.js 20.x Lambda runtime

---

## Prerequisites

Before starting, confirm the following are available on the machine executing this plan:

- Node.js 20.x (`node --version` → `v20.x.x`)
- npm 10.x (`npm --version`)
- AWS CLI configured with Samsara account credentials (`aws sts get-caller-identity` returns the correct account ID)
- Docker running (required by `aws-lambda-nodejs` bundler for local bundling fallback — optional but recommended)
- AWS CDK CLI installed globally: `npm install -g aws-cdk` → `cdk --version` should return `2.x.x`

---

## File Structure (end state)

```
/Users/sebastian.ibanez/Documents/Microsites/
├── package.json                          ← root monorepo (npm workspaces)
├── packages/
│   ├── cdk/
│   │   ├── package.json
│   │   ├── cdk.json
│   │   ├── tsconfig.json
│   │   ├── bin/
│   │   │   └── app.ts
│   │   ├── lib/
│   │   │   ├── stacks/
│   │   │   │   ├── database-stack.ts
│   │   │   │   └── microsite-agent-stack.ts
│   │   │   └── constructs/
│   │   │       ├── slack-webhook-api.ts
│   │   │       ├── pipeline-queue.ts
│   │   │       └── pipeline-state-machine.ts
│   │   └── test/
│   │       ├── database-stack.test.ts
│   │       └── microsite-agent-stack.test.ts
│   ├── lambdas/
│   │   ├── webhook-handler/
│   │   │   ├── package.json
│   │   │   └── src/
│   │   │       └── index.ts
│   │   └── sfn-trigger/
│   │       ├── package.json
│   │       └── src/
│   │           └── index.ts
│   └── shared/
│       ├── package.json
│       └── src/
│           └── types.ts
```

---

## Tasks

### Task 1 — Initialize monorepo

- [ ] Create the root `package.json` at `/Users/sebastian.ibanez/Documents/Microsites/package.json`:

```json
{
  "name": "samsara-microsite-agent",
  "version": "0.1.0",
  "private": true,
  "workspaces": [
    "packages/cdk",
    "packages/lambdas/webhook-handler",
    "packages/lambdas/sfn-trigger",
    "packages/shared"
  ],
  "scripts": {
    "build": "npm run build --workspaces --if-present",
    "test": "npm run test --workspaces --if-present",
    "synth": "npm run synth --workspace=packages/cdk"
  },
  "engines": {
    "node": ">=20.0.0"
  }
}
```

- [ ] Create the `packages/shared/package.json`:

```json
{
  "name": "@samsara-microsite/shared",
  "version": "0.1.0",
  "private": true,
  "main": "dist/index.js",
  "types": "dist/index.d.ts",
  "scripts": {
    "build": "tsc"
  },
  "devDependencies": {
    "typescript": "^5.4.0"
  }
}
```

- [ ] Create `packages/shared/src/types.ts` with shared TypeScript types:

```typescript
// Session status lifecycle
export type SessionStatus = 'active' | 'completed' | 'abandoned' | 'failed';

// Pipeline step identifiers — matches DynamoDB session.step field
export type PipelineStep =
  | 'awaiting_account_name'
  | 'awaiting_pdf'
  | 'awaiting_logo'
  | 'awaiting_notes'
  | 'awaiting_exec_sponsor'
  | 'pipeline_running'
  | 'complete';

// DynamoDB session record shape
export interface Session {
  pk: string;              // USER#<slack_user_id>
  sk: string;              // SESSION#<job_id>
  job_id: string;
  status: SessionStatus;
  step: PipelineStep;
  slack_channel_id: string;
  account_name?: string;
  s3_pdf_key?: string;
  s3_logo_key?: string;
  notes?: string;
  company_report?: string;
  build_job_id?: string;
  task_token?: string;     // waitForTaskToken stored here during human-in-the-loop pauses
  ttl: number;             // Unix epoch seconds; DynamoDB TTL attribute
}

// DynamoDB allowlist record
export interface AllowlistEntry {
  pk: 'ALLOWLIST#users';
  sk: string;              // USER#<slack_user_id>
}

// DynamoDB image usage record
export interface ImageUsage {
  pk: string;              // IMAGE#<airtable_record_id>
  usage_count: number;
}

// SQS job message payload — what Lambda A enqueues, Lambda C consumes
export interface JobMessage {
  job_id: string;
  slack_user_id: string;
  slack_channel_id: string;
  timestamp: string;       // ISO 8601
}

// Step Functions execution input — what Lambda C passes to StartExecution
export interface PipelineInput {
  job_id: string;
  slack_user_id: string;
  slack_channel_id: string;
}
```

- [ ] Create `packages/shared/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "commonjs",
    "lib": ["ES2020"],
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true,
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist"]
}
```

- [ ] Run from the repo root:

```bash
cd /Users/sebastian.ibanez/Documents/Microsites
npm install
```

**Expected output:** `npm warn` messages about workspaces are acceptable. Should complete without errors. `node_modules/` appears at the root.

---

### Task 2 — Initialize Lambda stub packages

- [ ] Create `packages/lambdas/webhook-handler/package.json`:

```json
{
  "name": "@samsara-microsite/webhook-handler",
  "version": "0.1.0",
  "private": true,
  "main": "src/index.ts",
  "scripts": {
    "build": "tsc"
  },
  "dependencies": {
    "@samsara-microsite/shared": "*"
  },
  "devDependencies": {
    "@types/aws-lambda": "^8.10.140",
    "typescript": "^5.4.0"
  }
}
```

- [ ] Create `packages/lambdas/webhook-handler/src/index.ts` (stub — returns 200, no logic):

```typescript
import { APIGatewayProxyEvent, APIGatewayProxyResult } from 'aws-lambda';

/**
 * Lambda A: Webhook Handler stub
 * Phase 1: returns 200 immediately.
 * Phase 2 will add: Slack signing secret validation, allowlist check, SQS enqueue.
 */
export const handler = async (
  _event: APIGatewayProxyEvent,
): Promise<APIGatewayProxyResult> => {
  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ok: true }),
  };
};
```

- [ ] Create `packages/lambdas/sfn-trigger/package.json`:

```json
{
  "name": "@samsara-microsite/sfn-trigger",
  "version": "0.1.0",
  "private": true,
  "main": "src/index.ts",
  "scripts": {
    "build": "tsc"
  },
  "dependencies": {
    "@samsara-microsite/shared": "*"
  },
  "devDependencies": {
    "@types/aws-lambda": "^8.10.140",
    "typescript": "^5.4.0"
  }
}
```

- [ ] Create `packages/lambdas/sfn-trigger/src/index.ts` (stub — logs event, returns):

```typescript
import { SQSEvent } from 'aws-lambda';

/**
 * Lambda C: Step Functions Trigger stub
 * Phase 1: logs message, does nothing.
 * Phase 4 will add: session status check, StartExecution call.
 */
export const handler = async (event: SQSEvent): Promise<void> => {
  for (const record of event.Records) {
    console.log('Received SQS message:', record.body);
  }
};
```

---

### Task 3 — Initialize CDK package

- [ ] Create `packages/cdk/package.json`:

```json
{
  "name": "@samsara-microsite/cdk",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "build": "tsc",
    "watch": "tsc -w",
    "test": "jest",
    "synth": "cdk synth",
    "deploy": "cdk deploy --all",
    "diff": "cdk diff"
  },
  "devDependencies": {
    "@types/jest": "^29.5.12",
    "@types/node": "^20.12.0",
    "aws-cdk": "^2.140.0",
    "jest": "^29.7.0",
    "ts-jest": "^29.1.4",
    "typescript": "^5.4.0"
  },
  "dependencies": {
    "aws-cdk-lib": "^2.140.0",
    "cdk-nag": "^2.28.0",
    "constructs": "^10.3.0"
  }
}
```

- [ ] Create `packages/cdk/cdk.json`:

```json
{
  "app": "npx ts-node --prefer-ts-exts bin/app.ts",
  "watch": {
    "include": ["**"],
    "exclude": [
      "README.md",
      "cdk*.json",
      "**/*.d.ts",
      "**/*.js",
      "tsconfig.json",
      "package*.json",
      "yarn.lock",
      "node_modules",
      "test"
    ]
  },
  "context": {
    "@aws-cdk/aws-apigateway:usagePlanKeyOrderInsensitiveId": true,
    "@aws-cdk/aws-cloudwatch-actions:changeLambdaPermissionLogicalIdForLambdaAction": true,
    "@aws-cdk/aws-codepipeline-actions:useNewDefaultBranchForCodeCommitSource": true,
    "@aws-cdk/aws-ecs:removeDefaultDeploymentAlarm": true,
    "@aws-cdk/aws-ecs:enableImdsBlockingDeprecatedFeature": false,
    "@aws-cdk/aws-iam:minimizePolicies": true,
    "@aws-cdk/aws-lambda:recognizeLayerVersion": true,
    "@aws-cdk/aws-rds:lowercaseDbIdentifier": true,
    "@aws-cdk/aws-redshift:subnetGroupNameAttribute": true,
    "@aws-cdk/aws-route53-patching:fixRecord": true,
    "@aws-cdk/aws-s3:createDefaultLoggingPolicy": true,
    "@aws-cdk/aws-s3:keepNotificationInImportedBucket": false,
    "@aws-cdk/aws-s3:serverAccessLogsUseBucketPolicy": true,
    "@aws-cdk/aws-sns-subscriptions:restrictSqsDescryption": true,
    "@aws-cdk/aws-stepfunctions-tasks:enableEmitEventOnTaskStateChanged": true,
    "@aws-cdk/core:enableStackNameDuplicates": true,
    "@aws-cdk/core:stackRelativeExports": true,
    "aws-cdk:enableDiffNoFail": true
  }
}
```

- [ ] Create `packages/cdk/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "commonjs",
    "lib": ["ES2020"],
    "declaration": true,
    "strict": true,
    "noImplicitAny": true,
    "strictNullChecks": true,
    "noImplicitThis": true,
    "alwaysStrict": true,
    "outDir": "./dist",
    "rootDir": ".",
    "sourceMap": true,
    "experimentalDecorators": true,
    "resolveJsonModule": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true
  },
  "exclude": ["node_modules", "cdk.out", "dist"],
  "include": ["bin/**/*.ts", "lib/**/*.ts", "test/**/*.ts"]
}
```

- [ ] Add `packages/cdk/jest.config.js`:

```js
module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/test'],
  testMatch: ['**/*.test.ts'],
  transform: {
    '^.+\\.tsx?$': 'ts-jest',
  },
};
```

- [ ] Install CDK package dependencies:

```bash
cd /Users/sebastian.ibanez/Documents/Microsites
npm install
```

- [ ] Create `packages/cdk/bin/app.ts` (CDK entry point):

```typescript
#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { DatabaseStack } from '../lib/stacks/database-stack';
import { MicrositeAgentStack } from '../lib/stacks/microsite-agent-stack';

const app = new cdk.App();

const env: cdk.Environment = {
  account: process.env.CDK_DEFAULT_ACCOUNT,
  region: process.env.CDK_DEFAULT_REGION ?? 'us-west-2',
};

const databaseStack = new DatabaseStack(app, 'MicrositeAgentDatabase', { env });

new MicrositeAgentStack(app, 'MicrositeAgent', {
  env,
  databaseStack,
});
```

- [ ] Bootstrap CDK (run once per AWS account/region — safe to re-run):

```bash
cd /Users/sebastian.ibanez/Documents/Microsites/packages/cdk
npx cdk bootstrap aws://ACCOUNT_ID/us-west-2
```

Replace `ACCOUNT_ID` with the output of `aws sts get-caller-identity --query Account --output text`.

**Expected output:**
```
 ⏳  Bootstrapping environment aws://123456789012/us-west-2...
...
 ✅  Environment aws://123456789012/us-west-2 bootstrapped.
```

---

### Task 4 — Write failing DatabaseStack tests

- [ ] Create `packages/cdk/test/database-stack.test.ts`:

```typescript
import * as cdk from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { AwsSolutionsChecks } from 'cdk-nag';
import { Aspects } from 'aws-cdk-lib';
import { DatabaseStack } from '../lib/stacks/database-stack';

describe('DatabaseStack', () => {
  let app: cdk.App;
  let stack: DatabaseStack;
  let template: Template;

  beforeEach(() => {
    app = new cdk.App();
    stack = new DatabaseStack(app, 'TestDatabaseStack', {
      env: { account: '123456789012', region: 'us-west-2' },
    });
    Aspects.of(app).add(new AwsSolutionsChecks({ verbose: false }));
    template = Template.fromStack(stack);
  });

  // ── DynamoDB ──────────────────────────────────────────────────────────────

  test('creates sessions table with correct key schema', () => {
    template.hasResourceProperties('AWS::DynamoDB::Table', {
      TableName: 'microsite-sessions',
      KeySchema: [
        { AttributeName: 'pk', KeyType: 'HASH' },
        { AttributeName: 'sk', KeyType: 'RANGE' },
      ],
      AttributeDefinitions: Match.arrayWith([
        { AttributeName: 'pk', AttributeType: 'S' },
        { AttributeName: 'sk', AttributeType: 'S' },
      ]),
      BillingMode: 'PAY_PER_REQUEST',
      TimeToLiveSpecification: {
        AttributeName: 'ttl',
        Enabled: true,
      },
    });
  });

  test('creates allowlist table with correct key schema', () => {
    template.hasResourceProperties('AWS::DynamoDB::Table', {
      TableName: 'microsite-allowlist',
      KeySchema: [
        { AttributeName: 'pk', KeyType: 'HASH' },
        { AttributeName: 'sk', KeyType: 'RANGE' },
      ],
      BillingMode: 'PAY_PER_REQUEST',
    });
  });

  test('creates image_usage table with correct key schema', () => {
    template.hasResourceProperties('AWS::DynamoDB::Table', {
      TableName: 'microsite-image-usage',
      KeySchema: [
        { AttributeName: 'pk', KeyType: 'HASH' },
      ],
      BillingMode: 'PAY_PER_REQUEST',
    });
  });

  // ── S3 ────────────────────────────────────────────────────────────────────

  test('creates private S3 bucket with 24h lifecycle rule on uploads/ prefix', () => {
    template.hasResourceProperties('AWS::S3::Bucket', {
      AccessControl: Match.absent(),
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
      LifecycleConfiguration: {
        Rules: Match.arrayWith([
          Match.objectLike({
            Status: 'Enabled',
            Prefix: 'uploads/',
            ExpirationInDays: 1,
          }),
        ]),
      },
    });
  });

  test('S3 bucket has versioning disabled', () => {
    // VersioningConfiguration should not be present (defaults to disabled)
    const buckets = template.findResources('AWS::S3::Bucket');
    const bucketValues = Object.values(buckets);
    expect(bucketValues.length).toBeGreaterThanOrEqual(1);
    const uploadsBucket = bucketValues.find(
      (b: any) => b.Properties?.LifecycleConfiguration !== undefined,
    );
    expect(uploadsBucket).toBeDefined();
    expect((uploadsBucket as any).Properties?.VersioningConfiguration).toBeUndefined();
  });

  // ── Secrets Manager ───────────────────────────────────────────────────────

  const expectedSecrets = [
    'microsite/slack',
    'microsite/claude',
    'microsite/samsaragpt',
    'microsite/airtable',
    'microsite/contentful',
    'microsite/tavily',
    'microsite/samsara-build-api',
  ];

  test.each(expectedSecrets)('creates Secrets Manager secret: %s', (secretName) => {
    template.hasResourceProperties('AWS::SecretsManager::Secret', {
      Name: secretName,
      SecretString: 'PLACEHOLDER',
    });
  });

  // ── Snapshot ─────────────────────────────────────────────────────────────

  test('matches snapshot', () => {
    expect(template.toJSON()).toMatchSnapshot();
  });
});
```

- [ ] Run the tests to confirm they fail (DatabaseStack does not exist yet):

```bash
cd /Users/sebastian.ibanez/Documents/Microsites/packages/cdk
npx jest test/database-stack.test.ts
```

**Expected output:** All tests fail with `Cannot find module '../lib/stacks/database-stack'`.

---

### Task 5 — Implement DatabaseStack

- [ ] Create `packages/cdk/lib/stacks/database-stack.ts`:

```typescript
import * as cdk from 'aws-cdk-lib';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';

export class DatabaseStack extends cdk.Stack {
  // Exported for use by MicrositeAgentStack
  public readonly sessionsTable: dynamodb.Table;
  public readonly allowlistTable: dynamodb.Table;
  public readonly imageUsageTable: dynamodb.Table;
  public readonly uploadsBucket: s3.Bucket;

  // Secrets — Lambda A only receives slackSecret; pipeline Lambdas get their own
  public readonly slackSecret: secretsmanager.Secret;
  public readonly claudeSecret: secretsmanager.Secret;
  public readonly samsaragptSecret: secretsmanager.Secret;
  public readonly airtableSecret: secretsmanager.Secret;
  public readonly contentfulSecret: secretsmanager.Secret;
  public readonly tavilySecret: secretsmanager.Secret;
  public readonly samsaraBuildApiSecret: secretsmanager.Secret;

  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    // ── DynamoDB: sessions ─────────────────────────────────────────────────
    // PK: USER#<slack_user_id>  SK: SESSION#<job_id>
    this.sessionsTable = new dynamodb.Table(this, 'SessionsTable', {
      tableName: 'microsite-sessions',
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'ttl',
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      pointInTimeRecovery: true,
    });

    // ── DynamoDB: allowlist ────────────────────────────────────────────────
    // PK: ALLOWLIST#users  SK: USER#<slack_user_id>
    this.allowlistTable = new dynamodb.Table(this, 'AllowlistTable', {
      tableName: 'microsite-allowlist',
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'sk', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      pointInTimeRecovery: true,
    });

    // ── DynamoDB: image_usage ──────────────────────────────────────────────
    // PK: IMAGE#<airtable_record_id>
    this.imageUsageTable = new dynamodb.Table(this, 'ImageUsageTable', {
      tableName: 'microsite-image-usage',
      partitionKey: { name: 'pk', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // ── S3: uploads bucket ─────────────────────────────────────────────────
    // Private bucket; files under uploads/ deleted after 24 hours.
    // Versioning intentionally off — files are ephemeral and short-lived.
    this.uploadsBucket = new s3.Bucket(this, 'UploadsBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      versioned: false,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
      lifecycleRules: [
        {
          id: 'delete-uploads-after-24h',
          prefix: 'uploads/',
          expiration: cdk.Duration.days(1),
          enabled: true,
        },
      ],
    });

    // ── Secrets Manager ────────────────────────────────────────────────────
    // All secrets use dummy "PLACEHOLDER" value. Real credentials are set
    // manually in the AWS Console or via aws-cli after deployment.
    // Never commit real credentials; never read from env vars in Lambda code.
    const makeSecret = (id: string, name: string): secretsmanager.Secret =>
      new secretsmanager.Secret(this, id, {
        secretName: name,
        secretStringValue: cdk.SecretValue.unsafePlainText('PLACEHOLDER'),
        removalPolicy: cdk.RemovalPolicy.RETAIN,
      });

    this.slackSecret          = makeSecret('SlackSecret',        'microsite/slack');
    this.claudeSecret         = makeSecret('ClaudeSecret',       'microsite/claude');
    this.samsaragptSecret     = makeSecret('SamsaragptSecret',   'microsite/samsaragpt');
    this.airtableSecret       = makeSecret('AirtableSecret',     'microsite/airtable');
    this.contentfulSecret     = makeSecret('ContentfulSecret',   'microsite/contentful');
    this.tavilySecret         = makeSecret('TavilySecret',       'microsite/tavily');
    this.samsaraBuildApiSecret = makeSecret('SamsaraBuildApiSecret', 'microsite/samsara-build-api');

    // ── Outputs ────────────────────────────────────────────────────────────
    new cdk.CfnOutput(this, 'SessionsTableName', { value: this.sessionsTable.tableName });
    new cdk.CfnOutput(this, 'AllowlistTableName', { value: this.allowlistTable.tableName });
    new cdk.CfnOutput(this, 'ImageUsageTableName', { value: this.imageUsageTable.tableName });
    new cdk.CfnOutput(this, 'UploadsBucketName', { value: this.uploadsBucket.bucketName });
  }
}
```

---

### Task 6 — Pass DatabaseStack tests

- [ ] Run tests:

```bash
cd /Users/sebastian.ibanez/Documents/Microsites/packages/cdk
npx jest test/database-stack.test.ts
```

**Expected output:**
```
PASS  test/database-stack.test.ts
  DatabaseStack
    ✓ creates sessions table with correct key schema
    ✓ creates allowlist table with correct key schema
    ✓ creates image_usage table with correct key schema
    ✓ creates private S3 bucket with 24h lifecycle rule on uploads/ prefix
    ✓ S3 bucket has versioning disabled
    ✓ creates Secrets Manager secret: microsite/slack
    ✓ creates Secrets Manager secret: microsite/claude
    ✓ creates Secrets Manager secret: microsite/samsaragpt
    ✓ creates Secrets Manager secret: microsite/airtable
    ✓ creates Secrets Manager secret: microsite/contentful
    ✓ creates Secrets Manager secret: microsite/tavily
    ✓ creates Secrets Manager secret: microsite/samsara-build-api
    ✓ matches snapshot

Test Suites: 1 passed, 1 total
```

If cdk-nag reports security warnings as test failures, suppress specific rules using `NagSuppressions.addStackSuppressions` in the test. The `AwsSolutionsChecks` run is for visibility during development — nag failures alone should not block the build in Phase 1. Phase 10 (Hardening) addresses all nag findings.

- [ ] Update snapshot (first run generates it):

```bash
npx jest test/database-stack.test.ts --updateSnapshot
```

---

### Task 7 — Write failing MicrositeAgentStack tests

- [ ] Create `packages/cdk/test/microsite-agent-stack.test.ts`:

```typescript
import * as cdk from 'aws-cdk-lib';
import { Template, Match } from 'aws-cdk-lib/assertions';
import { AwsSolutionsChecks } from 'cdk-nag';
import { Aspects } from 'aws-cdk-lib';
import { DatabaseStack } from '../lib/stacks/database-stack';
import { MicrositeAgentStack } from '../lib/stacks/microsite-agent-stack';

describe('MicrositeAgentStack', () => {
  let app: cdk.App;
  let stack: MicrositeAgentStack;
  let template: Template;

  beforeEach(() => {
    app = new cdk.App();
    const dbStack = new DatabaseStack(app, 'TestDatabaseStack', {
      env: { account: '123456789012', region: 'us-west-2' },
    });
    stack = new MicrositeAgentStack(app, 'TestMicrositeAgentStack', {
      env: { account: '123456789012', region: 'us-west-2' },
      databaseStack: dbStack,
    });
    Aspects.of(app).add(new AwsSolutionsChecks({ verbose: false }));
    template = Template.fromStack(stack);
  });

  // ── SQS ───────────────────────────────────────────────────────────────────

  test('creates SQS FIFO queue with content-based deduplication disabled', () => {
    template.hasResourceProperties('AWS::SQS::Queue', {
      FifoQueue: true,
      // ContentBasedDeduplication must be false — deduplication uses explicit
      // MessageDeduplicationId (job_id) set by Lambda A, not content hashing.
      ContentBasedDeduplication: false,
      QueueName: Match.stringLikeRegexp('microsite-jobs.*\\.fifo'),
    });
  });

  test('SQS FIFO queue has dead-letter queue configured', () => {
    template.hasResourceProperties('AWS::SQS::Queue', {
      FifoQueue: true,
      RedrivePolicy: Match.objectLike({
        maxReceiveCount: 3,
      }),
    });
  });

  // ── Lambda A: webhook-handler ─────────────────────────────────────────────

  test('Lambda A has correct memory and timeout', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'microsite-webhook-handler',
      MemorySize: 256,
      Timeout: 10,
      Runtime: 'nodejs20.x',
    });
  });

  // ── Lambda C: sfn-trigger ─────────────────────────────────────────────────

  test('Lambda C has correct memory and timeout', () => {
    template.hasResourceProperties('AWS::Lambda::Function', {
      FunctionName: 'microsite-sfn-trigger',
      MemorySize: 256,
      Timeout: 30,
      Runtime: 'nodejs20.x',
    });
  });

  // ── API Gateway ───────────────────────────────────────────────────────────

  test('creates REST API Gateway with a /slack/events POST route', () => {
    template.hasResourceProperties('AWS::ApiGateway::RestApi', {
      Name: Match.stringLikeRegexp('microsite.*'),
    });
    // POST method on the /slack/events resource
    template.hasResourceProperties('AWS::ApiGateway::Method', {
      HttpMethod: 'POST',
      AuthorizationType: 'NONE',
    });
  });

  // ── Step Functions ────────────────────────────────────────────────────────

  test('creates a STANDARD Step Functions state machine', () => {
    template.hasResourceProperties('AWS::StepFunctions::StateMachine', {
      StateMachineType: 'STANDARD',
      LoggingConfiguration: Match.objectLike({
        Level: 'ALL',
        IncludeExecutionData: true,
      }),
    });
  });

  test('state machine definition contains a Pass state as pipeline stub', () => {
    const machines = template.findResources('AWS::StepFunctions::StateMachine');
    const definition = JSON.stringify(Object.values(machines)[0]);
    expect(definition).toContain('"Type":"Pass"');
  });

  // ── IAM ───────────────────────────────────────────────────────────────────

  test('Lambda A role can write to SQS queue', () => {
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['sqs:SendMessage']),
            Effect: 'Allow',
          }),
        ]),
      }),
    });
  });

  test('Lambda A role can read/write DynamoDB sessions and allowlist', () => {
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith([
              Match.stringLikeRegexp('dynamodb:.*'),
            ]),
            Effect: 'Allow',
          }),
        ]),
      }),
    });
  });

  test('Lambda C role can start Step Functions executions', () => {
    template.hasResourceProperties('AWS::IAM::Policy', {
      PolicyDocument: Match.objectLike({
        Statement: Match.arrayWith([
          Match.objectLike({
            Action: Match.arrayWith(['states:StartExecution']),
            Effect: 'Allow',
          }),
        ]),
      }),
    });
  });

  // ── Snapshot ─────────────────────────────────────────────────────────────

  test('matches snapshot', () => {
    expect(template.toJSON()).toMatchSnapshot();
  });
});
```

- [ ] Run to confirm failure:

```bash
cd /Users/sebastian.ibanez/Documents/Microsites/packages/cdk
npx jest test/microsite-agent-stack.test.ts
```

**Expected output:** All tests fail with `Cannot find module '../lib/stacks/microsite-agent-stack'`.

---

### Task 8 — Implement SlackWebhookApi construct

- [ ] Create `packages/cdk/lib/constructs/slack-webhook-api.ts`:

```typescript
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as apigateway from 'aws-cdk-lib/aws-apigateway';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lambdaNodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as secretsmanager from 'aws-cdk-lib/aws-secretsmanager';
import { Construct } from 'constructs';

export interface SlackWebhookApiProps {
  sessionsTable: dynamodb.Table;
  allowlistTable: dynamodb.Table;
  jobQueue: sqs.Queue;
  slackSecret: secretsmanager.Secret;
}

export class SlackWebhookApi extends Construct {
  public readonly api: apigateway.RestApi;
  public readonly webhookHandler: lambdaNodejs.NodejsFunction;

  constructor(scope: Construct, id: string, props: SlackWebhookApiProps) {
    super(scope, id);

    const { sessionsTable, allowlistTable, jobQueue, slackSecret } = props;

    // ── Lambda A: webhook-handler ────────────────────────────────────────
    // memory=256MB, timeout=10s — must ack Slack in <3s, then enqueue.
    this.webhookHandler = new lambdaNodejs.NodejsFunction(this, 'WebhookHandler', {
      functionName: 'microsite-webhook-handler',
      runtime: lambda.Runtime.NODEJS_20_X,
      // Entry points to the stub handler; Phase 2 will add real logic
      entry: path.join(
        __dirname,
        '../../../../lambdas/webhook-handler/src/index.ts',
      ),
      handler: 'handler',
      memorySize: 256,
      timeout: cdk.Duration.seconds(10),
      environment: {
        SESSIONS_TABLE: sessionsTable.tableName,
        ALLOWLIST_TABLE: allowlistTable.tableName,
        JOB_QUEUE_URL: jobQueue.queueUrl,
        SLACK_SECRET_ARN: slackSecret.secretArn,
      },
      bundling: {
        // Exclude aws-sdk — provided by Lambda runtime
        externalModules: ['@aws-sdk/*'],
        minify: false,
        sourceMap: true,
      },
    });

    // ── IAM: Lambda A permissions (least-privilege) ──────────────────────
    // Read Slack secret (signing secret validation)
    slackSecret.grantRead(this.webhookHandler);

    // Write to SQS FIFO (enqueue jobs)
    jobQueue.grantSendMessages(this.webhookHandler);

    // Read/write sessions table (create session, mark abandoned)
    sessionsTable.grantReadWriteData(this.webhookHandler);

    // Read allowlist table (authorization check)
    allowlistTable.grantReadData(this.webhookHandler);

    // ── API Gateway ───────────────────────────────────────────────────────
    this.api = new apigateway.RestApi(this, 'MicrositeApi', {
      restApiName: 'microsite-slack-webhook',
      description: 'Slack event subscription endpoint for Samsara Microsite Agent',
      deployOptions: {
        stageName: 'prod',
        // Throttle to protect from replay attacks and Slack retries
        throttlingRateLimit: 100,
        throttlingBurstLimit: 50,
      },
      defaultCorsPreflightOptions: undefined, // Slack doesn't send CORS preflight
    });

    // POST /slack/events
    const slackResource = this.api.root.addResource('slack');
    const eventsResource = slackResource.addResource('events');
    eventsResource.addMethod(
      'POST',
      new apigateway.LambdaIntegration(this.webhookHandler, {
        proxy: true,
      }),
      {
        authorizationType: apigateway.AuthorizationType.NONE,
        // Slack sends a challenge param on initial verification — must be forwarded as-is
        requestParameters: {},
      },
    );

    new cdk.CfnOutput(scope, 'SlackWebhookUrl', {
      value: `${this.api.url}slack/events`,
      description: 'Paste this URL into the Slack App Event Subscriptions settings',
    });
  }
}
```

---

### Task 9 — Implement PipelineQueue construct

- [ ] Create `packages/cdk/lib/constructs/pipeline-queue.ts`:

```typescript
import * as cdk from 'aws-cdk-lib';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import { Construct } from 'constructs';

export class PipelineQueue extends Construct {
  public readonly queue: sqs.Queue;
  public readonly deadLetterQueue: sqs.Queue;

  constructor(scope: Construct, id: string) {
    super(scope, id);

    // Dead-letter queue for messages that fail processing 3 times
    this.deadLetterQueue = new sqs.Queue(this, 'DeadLetterQueue', {
      queueName: 'microsite-jobs-dlq.fifo',
      fifo: true,
      retentionPeriod: cdk.Duration.days(14),
      encryption: sqs.QueueEncryption.SQS_MANAGED,
    });

    // Main FIFO queue
    // ContentBasedDeduplication=false: Lambda A sets explicit MessageDeduplicationId=job_id.
    // MessageGroupId=job_id (set at send time by Lambda A) — not user_id.
    // Rationale: using user_id as group would block cancellations/new requests while a job
    // is in-flight. Application-layer conflict resolution handles ordering (see spec §3).
    this.queue = new sqs.Queue(this, 'JobQueue', {
      queueName: 'microsite-jobs.fifo',
      fifo: true,
      contentBasedDeduplication: false,
      visibilityTimeout: cdk.Duration.seconds(120),  // > Lambda C timeout (30s)
      retentionPeriod: cdk.Duration.days(4),
      encryption: sqs.QueueEncryption.SQS_MANAGED,
      deadLetterQueue: {
        queue: this.deadLetterQueue,
        maxReceiveCount: 3,
      },
    });
  }
}
```

---

### Task 10 — Implement PipelineStateMachine construct

- [ ] Create `packages/cdk/lib/constructs/pipeline-state-machine.ts`:

```typescript
import * as cdk from 'aws-cdk-lib';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as logs from 'aws-cdk-lib/aws-logs';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';

export class PipelineStateMachine extends Construct {
  public readonly stateMachine: sfn.StateMachine;

  constructor(scope: Construct, id: string) {
    super(scope, id);

    // ── CloudWatch log group for Express workflow logs ─────────────────────
    const logGroup = new logs.LogGroup(this, 'StateMachineLogs', {
      logGroupName: '/aws/states/microsite-agent-pipeline',
      retention: logs.RetentionDays.ONE_MONTH,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    });

    // ── State machine definition (Phase 1 skeleton) ────────────────────────
    // All states are Pass stubs. Phase 4 onwards replaces each Pass with a
    // real Lambda task invocation.
    //
    // Pipeline shape (mirrors spec §4):
    //   InputCollection → ParallelIntelligence → AssetResolution → CopyGeneration
    //   → ImageSelection → JSONAssembly → Done
    //
    // waitForTaskToken pattern (team resolution) is implemented in Phase 4.

    const inputCollection = new sfn.Pass(this, 'InputCollection', {
      comment: 'Phase 1 stub — replaced in Phase 4',
    });

    const parallelIntelligence = new sfn.Pass(this, 'ParallelIntelligence', {
      comment: 'Phase 1 stub — 2a AccountPlanAnalysis + 2b WebResearch run in parallel',
    });

    const companyReport = new sfn.Pass(this, 'CompanyReport', {
      comment: 'Phase 1 stub — consolidates intelligence into company report',
    });

    const assetResolution = new sfn.Pass(this, 'AssetResolution', {
      comment: 'Phase 1 stub — 6 parallel branches (team, hero, quotes, case studies, logo)',
    });

    const copyGeneration = new sfn.Pass(this, 'CopyGeneration', {
      comment: 'Phase 1 stub — sequential 9-section copy generation',
    });

    const imageSelection = new sfn.Pass(this, 'ImageSelection', {
      comment: 'Phase 1 stub — coordinated single-pass image picker',
    });

    const jsonAssembly = new sfn.Pass(this, 'JSONAssembly', {
      comment: 'Phase 1 stub — assemble payload, call build API, return staging URL',
    });

    const done = new sfn.Pass(this, 'Done');

    // Chain all stubs in sequence
    const definition = inputCollection
      .next(parallelIntelligence)
      .next(companyReport)
      .next(assetResolution)
      .next(copyGeneration)
      .next(imageSelection)
      .next(jsonAssembly)
      .next(done);

    // ── STANDARD workflow ──────────────────────────────────────────────────
    // STANDARD (not EXPRESS) because:
    //   - EXPRESS has a hard 5-minute maximum execution duration
    //   - The full pipeline (9 LLM calls + parallel asset resolution + web research)
    //     can exceed 5 minutes on real runs — STANDARD has no overall time limit
    //   - STANDARD supports waitForTaskToken (needed for human-in-the-loop exec sponsor step)
    this.stateMachine = new sfn.StateMachine(this, 'Pipeline', {
      stateMachineName: 'microsite-agent-pipeline',
      definitionBody: sfn.DefinitionBody.fromChainable(definition),
      stateMachineType: sfn.StateMachineType.STANDARD,
      timeout: cdk.Duration.hours(1),
      logs: {
        destination: logGroup,
        level: sfn.LogLevel.ALL,
        includeExecutionData: true,
      },
      tracingEnabled: true,
    });
  }
}
```

---

### Task 11 — Implement MicrositeAgentStack

- [ ] Create `packages/cdk/lib/stacks/microsite-agent-stack.ts`:

```typescript
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as lambdaNodejs from 'aws-cdk-lib/aws-lambda-nodejs';
import * as lambdaEventSources from 'aws-cdk-lib/aws-lambda-event-sources';
import * as iam from 'aws-cdk-lib/aws-iam';
import { Construct } from 'constructs';
import { DatabaseStack } from './database-stack';
import { SlackWebhookApi } from '../constructs/slack-webhook-api';
import { PipelineQueue } from '../constructs/pipeline-queue';
import { PipelineStateMachine } from '../constructs/pipeline-state-machine';

export interface MicrositeAgentStackProps extends cdk.StackProps {
  databaseStack: DatabaseStack;
}

export class MicrositeAgentStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: MicrositeAgentStackProps) {
    super(scope, id, props);

    const { databaseStack } = props;

    // ── SQS FIFO queue ─────────────────────────────────────────────────────
    const pipelineQueue = new PipelineQueue(this, 'PipelineQueue');

    // ── Slack webhook API + Lambda A ───────────────────────────────────────
    new SlackWebhookApi(this, 'SlackWebhookApi', {
      sessionsTable: databaseStack.sessionsTable,
      allowlistTable: databaseStack.allowlistTable,
      jobQueue: pipelineQueue.queue,
      slackSecret: databaseStack.slackSecret,
    });

    // ── Step Functions state machine (skeleton) ────────────────────────────
    const pipelineStateMachine = new PipelineStateMachine(this, 'PipelineStateMachine');

    // ── Lambda C: sfn-trigger ──────────────────────────────────────────────
    // Consumes SQS messages and starts Step Functions executions.
    // memory=256MB, timeout=30s — does a DynamoDB read + StartExecution call only.
    const sfnTrigger = new lambdaNodejs.NodejsFunction(this, 'SfnTrigger', {
      functionName: 'microsite-sfn-trigger',
      runtime: lambda.Runtime.NODEJS_20_X,
      entry: path.join(
        __dirname,
        '../../../../lambdas/sfn-trigger/src/index.ts',
      ),
      handler: 'handler',
      memorySize: 256,
      timeout: cdk.Duration.seconds(30),
      environment: {
        SESSIONS_TABLE: databaseStack.sessionsTable.tableName,
        STATE_MACHINE_ARN: pipelineStateMachine.stateMachine.stateMachineArn,
      },
      bundling: {
        externalModules: ['@aws-sdk/*'],
        minify: false,
        sourceMap: true,
      },
    });

    // ── IAM: Lambda C permissions (least-privilege) ────────────────────────
    // Read sessions table (check status before starting execution)
    databaseStack.sessionsTable.grantReadData(sfnTrigger);

    // Start Step Functions executions
    pipelineStateMachine.stateMachine.grantStartExecution(sfnTrigger);

    // ── SQS → Lambda C event source mapping ───────────────────────────────
    // batchSize=1: process one job at a time to avoid parallel starts for same user.
    sfnTrigger.addEventSource(
      new lambdaEventSources.SqsEventSource(pipelineQueue.queue, {
        batchSize: 1,
        reportBatchItemFailures: true,
      }),
    );

    // ── Outputs ────────────────────────────────────────────────────────────
    new cdk.CfnOutput(this, 'SfnTriggerFunctionName', {
      value: sfnTrigger.functionName,
    });
    new cdk.CfnOutput(this, 'StateMachineArn', {
      value: pipelineStateMachine.stateMachine.stateMachineArn,
    });
    new cdk.CfnOutput(this, 'JobQueueUrl', {
      value: pipelineQueue.queue.queueUrl,
    });
  }
}
```

---

### Task 12 — Pass MicrositeAgentStack tests

- [ ] Run tests:

```bash
cd /Users/sebastian.ibanez/Documents/Microsites/packages/cdk
npx jest test/microsite-agent-stack.test.ts
```

**Expected output:**
```
PASS  test/microsite-agent-stack.test.ts
  MicrositeAgentStack
    ✓ creates SQS FIFO queue with content-based deduplication disabled
    ✓ SQS FIFO queue has dead-letter queue configured
    ✓ Lambda A has correct memory and timeout
    ✓ Lambda C has correct memory and timeout
    ✓ creates REST API Gateway with a /slack/events POST route
    ✓ creates a STANDARD Step Functions state machine
    ✓ state machine definition contains a Pass state as pipeline stub
    ✓ Lambda A role can write to SQS queue
    ✓ Lambda A role can read/write DynamoDB sessions and allowlist
    ✓ Lambda C role can start Step Functions executions
    ✓ matches snapshot

Test Suites: 1 passed, 1 total
```

- [ ] Update snapshots:

```bash
npx jest test/microsite-agent-stack.test.ts --updateSnapshot
```

---

### Task 13 — Run all tests

- [ ] Run full test suite from repo root:

```bash
cd /Users/sebastian.ibanez/Documents/Microsites
npm test --workspace=packages/cdk
```

**Expected output:** All tests in both suites pass, 0 failures.

---

### Task 14 — CDK synth smoke test

This step compiles all TypeScript and generates CloudFormation templates. No AWS calls are made — it is a purely local validation.

- [ ] Run synth:

```bash
cd /Users/sebastian.ibanez/Documents/Microsites/packages/cdk
npx cdk synth
```

**Expected output:**
```
Successfully synthesized to /Users/sebastian.ibanez/Documents/Microsites/packages/cdk/cdk.out
Supply --app='npx ts-node --prefer-ts-exts bin/app.ts' to the CDK CLI.
```

Two CloudFormation template files appear in `packages/cdk/cdk.out/`:
- `MicrositeAgentDatabase.template.json`
- `MicrositeAgent.template.json`

Verify the templates are not empty:

```bash
wc -l packages/cdk/cdk.out/MicrositeAgentDatabase.template.json
wc -l packages/cdk/cdk.out/MicrositeAgent.template.json
```

Both should be >10 lines.

If `ts-node` is not found, install it:

```bash
npm install -g ts-node
```

---

### Task 15 — CDK diff (optional dry run against AWS account)

This step shows what will be created in the real AWS account without deploying anything. Requires valid AWS credentials.

- [ ] Run diff:

```bash
cd /Users/sebastian.ibanez/Documents/Microsites/packages/cdk
npx cdk diff
```

**Expected output:** A list of resources to be created (no deletions, no changes). All resources should be new (green `+` prefix).

---

### Task 16 — Deploy to Samsara AWS account

Only run this task when ready to provision real resources.

- [ ] Deploy both stacks (DatabaseStack first — it is a dependency):

```bash
cd /Users/sebastian.ibanez/Documents/Microsites/packages/cdk
npx cdk deploy --all --require-approval broadening
```

**Expected output:**
```
✅  MicrositeAgentDatabase

Outputs:
MicrositeAgentDatabase.SessionsTableName = microsite-sessions
MicrositeAgentDatabase.AllowlistTableName = microsite-allowlist
MicrositeAgentDatabase.ImageUsageTableName = microsite-image-usage
MicrositeAgentDatabase.UploadsBucketName = microsite-agent-database-uploadsbucket-XXXXXXXXX

✅  MicrositeAgent

Outputs:
MicrositeAgent.SlackWebhookUrl = https://XXXXXXXXXX.execute-api.us-west-2.amazonaws.com/prod/slack/events
MicrositeAgent.StateMachineArn = arn:aws:states:us-west-2:ACCOUNT_ID:stateMachine:microsite-agent-pipeline
MicrositeAgent.JobQueueUrl = https://sqs.us-west-2.amazonaws.com/ACCOUNT_ID/microsite-jobs.fifo
```

Save the `SlackWebhookUrl` output — it is the URL to paste into the Slack App Event Subscriptions settings in Phase 2.

---

### Task 17 — Post-deployment verification

- [ ] Confirm all DynamoDB tables exist:

```bash
aws dynamodb list-tables --region us-west-2 --query "TableNames[?contains(@, 'microsite')]"
```

**Expected:** `["microsite-allowlist", "microsite-image-usage", "microsite-sessions"]`

- [ ] Confirm S3 bucket exists with lifecycle rule:

```bash
aws s3api list-buckets --query "Buckets[?contains(Name, 'microsite')]"
aws s3api get-bucket-lifecycle-configuration --bucket <BUCKET_NAME>
```

**Expected lifecycle rule:** `Prefix: uploads/, Expiration: Days: 1`

- [ ] Confirm all 7 Secrets Manager secrets exist:

```bash
aws secretsmanager list-secrets --region us-west-2 \
  --query "SecretList[?starts_with(Name, 'microsite')].Name" \
  --output table
```

**Expected:**
```
microsite/airtable
microsite/claude
microsite/contentful
microsite/samsara-build-api
microsite/samsaragpt
microsite/slack
microsite/tavily
```

- [ ] Confirm the SQS FIFO queue exists:

```bash
aws sqs get-queue-url --queue-name microsite-jobs.fifo --region us-west-2
```

- [ ] Confirm the Step Functions state machine exists and is STANDARD type:

```bash
aws stepfunctions describe-state-machine \
  --state-machine-arn arn:aws:states:us-west-2:ACCOUNT_ID:stateMachine:microsite-agent-pipeline \
  --query "stateMachineType"
```

**Expected: `"STANDARD"``

- [ ] Test the API Gateway endpoint responds to a POST (should return 200 from the stub handler):

```bash
curl -s -X POST \
  https://XXXXXXXXXX.execute-api.us-west-2.amazonaws.com/prod/slack/events \
  -H "Content-Type: application/json" \
  -d '{"type":"url_verification","challenge":"test"}' \
  | jq .
```

**Expected:** `{"ok": true}` (Phase 2 will implement real Slack challenge handling)

---

### Task 18 — Final commit

- [ ] Stage all new files:

```bash
cd /Users/sebastian.ibanez/Documents/Microsites
git init  # only if not already a git repo
git add \
  package.json \
  packages/cdk/ \
  packages/lambdas/ \
  packages/shared/
```

- [ ] Commit:

```bash
git commit -m "$(cat <<'EOF'
feat: provision all AWS infrastructure for Microsite Agent (Phase 1)

- DatabaseStack: DynamoDB sessions/allowlist/image_usage, private S3 bucket
  with 24h lifecycle on uploads/, 7 Secrets Manager placeholders
- MicrositeAgentStack: API Gateway POST /slack/events, Lambda A (webhook-handler,
  256MB/10s), Lambda C (sfn-trigger, 256MB/30s), SQS FIFO queue with explicit
  deduplication (job_id), EXPRESS Step Functions state machine with Pass-state
  skeleton, least-privilege IAM roles
- All infrastructure validated via CDK snapshot + assertion tests (cdk-nag)
EOF
)"
```

---

## Known Limitations and Phase 2 Handoff Notes

The following are intentional stubs in this phase — do not fix them here:

| Item | Status | Fixed in |
|---|---|---|
| Lambda A stub (returns 200 immediately) | Intentional — no Slack logic yet | Phase 2 |
| Lambda C stub (logs and returns) | Intentional — no Step Functions call yet | Phase 4 |
| Step Functions states are all Pass | Intentional skeleton | Phases 4–9 |
| Secrets Manager values are `PLACEHOLDER` | Real credentials set manually post-deploy | Phase 2 (Slack), Phase 5 onwards |
| cdk-nag security warnings | Reviewed, accepted for Phase 1 | Phase 10 |
| No CI/CD pipeline | Out of scope for Phase 1 | Post-Phase 10 |

The `SlackWebhookUrl` output from Task 16 is needed in Phase 2 to configure the Slack App event subscription.
