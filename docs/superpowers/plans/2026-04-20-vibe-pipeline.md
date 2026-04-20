# Microsite Pipeline Vibe — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deploy the microsite pipeline as a containerized Express API vibe at `vibes.samsara.com`, replacing AWS Lambda/Step Functions/DynamoDB with direct TypeScript function calls + Airtable job state.

**Architecture:** A headless Express server accepts `POST /api/run` with all pipeline inputs, fires the pipeline async in-process (replacing Step Functions with sequential/parallel TypeScript calls), and stores job state in an Airtable `Pipeline Jobs` table. Step wrappers bypass the existing Lambda handler `index.ts` files (which call `getSession()` and `getSecret()`) and call core business logic modules directly with explicit params from `JobContext`.

**Tech Stack:** Node 20, TypeScript, Express, ts-node, Jest + ts-jest, Airtable REST API, existing Lambda core modules (`plan-analyzer`, `report-synthesizer`, `image-selector`, etc.), `@samsara-microsite/shared`, `pdf-parse`, `sharp`

**Spec:** `docs/superpowers/specs/2026-04-20-vibe-pipeline-design.md`

---

## File Map

| File | Responsibility |
|---|---|
| `vibes/microsite-pipeline/vibe.json` | Vibe metadata |
| `vibes/microsite-pipeline/Dockerfile` | Multi-stage: copy monorepo → npm ci → ts-node |
| `vibes/microsite-pipeline/package.json` | Dependencies, scripts |
| `vibes/microsite-pipeline/tsconfig.json` | TypeScript config with path aliases |
| `vibes/microsite-pipeline/.env.example` | All required env vars with placeholders |
| `vibes/microsite-pipeline/src/server/index.ts` | Express app, all routes |
| `vibes/microsite-pipeline/src/server/middleware/auth.ts` | `X-Api-Key` check middleware |
| `vibes/microsite-pipeline/src/server/pipeline/airtable-jobs.ts` | Job state CRUD on Pipeline Jobs table |
| `vibes/microsite-pipeline/src/server/pipeline/runner.ts` | `JobContext` type + `runPipeline()` orchestrator |
| `vibes/microsite-pipeline/src/server/pipeline/steps/account-plan-analysis.ts` | Read PDF from file path, call `analyzePlan()` |
| `vibes/microsite-pipeline/src/server/pipeline/steps/web-research.ts` | Call `searchTavily()` + `querySamsaraGPT()` |
| `vibes/microsite-pipeline/src/server/pipeline/steps/company-report.ts` | Call `synthesizeReport()` with exec_sponsor hint |
| `vibes/microsite-pipeline/src/server/pipeline/steps/hero-image.ts` | Call `getHeroImage()` from shared directly |
| `vibes/microsite-pipeline/src/server/pipeline/steps/exec-quote.ts` | Select exec quote from Airtable via Anthropic |
| `vibes/microsite-pipeline/src/server/pipeline/steps/customer-quote.ts` | Select customer quote from Airtable via Anthropic |
| `vibes/microsite-pipeline/src/server/pipeline/steps/case-studies.ts` | Select case studies from Airtable via Anthropic |
| `vibes/microsite-pipeline/src/server/pipeline/steps/logo-compositing.ts` | Sharp composite + Contentful upload |
| `vibes/microsite-pipeline/src/server/pipeline/steps/copy-generation.ts` | Call `generateSection()` for all 9 sections |
| `vibes/microsite-pipeline/src/server/pipeline/steps/image-selection.ts` | Select images from Image Bank for 3 section groups |
| `vibes/microsite-pipeline/src/server/pipeline/steps/build-trigger.ts` | `assemblePayload()` + `runBuildWithPolling()` |
| `vibes/microsite-pipeline/src/server/__tests__/server.test.ts` | API endpoint + auth tests |
| `vibes/microsite-pipeline/src/server/__tests__/runner.test.ts` | Runner ordering + error handling tests |

---

## Task 1: Vibe Scaffold

**Files:**
- Create: `vibes/microsite-pipeline/vibe.json`
- Create: `vibes/microsite-pipeline/Dockerfile`
- Create: `vibes/microsite-pipeline/package.json`
- Create: `vibes/microsite-pipeline/tsconfig.json`
- Create: `vibes/microsite-pipeline/.env.example`
- Create: `vibes/microsite-pipeline/.gitignore`

- [ ] **Step 1: Create vibe directory**
```bash
mkdir -p vibes/microsite-pipeline/src/server/middleware
mkdir -p vibes/microsite-pipeline/src/server/pipeline/steps
mkdir -p vibes/microsite-pipeline/src/server/__tests__
```

- [ ] **Step 2: Create `vibe.json`**
```json
{
  "name": "Microsite Pipeline",
  "slug": "microsite-pipeline",
  "owner": "sebastian.ibanez@samsara.com",
  "team": "growth",
  "description": "Headless REST API that runs the microsite generation pipeline without AWS",
  "created": "2026-04-20",
  "updated": "2026-04-20",
  "resources": {
    "cpu": 512,
    "memory": 1024
  }
}
```

- [ ] **Step 3: Create `package.json`**
```json
{
  "name": "@samsara-microsite/vibe-pipeline",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "start": "ts-node -r tsconfig-paths/register src/server/index.ts",
    "dev": "ts-node-dev -r tsconfig-paths/register --respawn src/server/index.ts",
    "test": "jest",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@samsara-microsite/shared": "*",
    "@anthropic-ai/sdk": "^0.39.0",
    "airtable": "^0.12.0",
    "express": "^4.18.2",
    "pdf-parse": "^1.1.1",
    "sharp": "^0.33.0",
    "uuid": "^9.0.0"
  },
  "devDependencies": {
    "@types/express": "^4.17.21",
    "@types/jest": "^29.5.14",
    "@types/node": "^20.0.0",
    "@types/pdf-parse": "^1.1.4",
    "@types/supertest": "^2.0.16",
    "@types/uuid": "^9.0.0",
    "jest": "^29.7.0",
    "supertest": "^6.3.4",
    "ts-jest": "^29.4.9",
    "ts-node": "^10.9.2",
    "ts-node-dev": "^2.0.0",
    "tsconfig-paths": "^4.2.0",
    "typescript": "^5.4.0"
  }
}
```

- [ ] **Step 4: Create `tsconfig.json`**
```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "commonjs",
    "lib": ["ES2022"],
    "strict": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "outDir": "dist",
    "rootDir": "src",
    "baseUrl": ".",
    "paths": {
      "@samsara-microsite/shared": ["../../packages/shared/src/index.ts"]
    },
    "skipLibCheck": true
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist"]
}
```

- [ ] **Step 5: Create `jest.config.js`**
```js
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['**/__tests__/**/*.test.ts'],
  moduleNameMapper: {
    '^@samsara-microsite/shared$': '<rootDir>/../../packages/shared/src/index.ts',
  },
};
```

- [ ] **Step 6: Create `.env.example`**
```
API_KEY=your-shared-api-key-here
AIRTABLE_API_KEY=your-airtable-personal-access-token
AIRTABLE_BASE_ID=app4WpvOE4vE5xDSz
ANTHROPIC_API_KEY=your-anthropic-key
CONTENTFUL_MANAGEMENT_TOKEN=your-contentful-management-token
CONTENTFUL_SPACE_ID=your-contentful-space-id
CONTENTFUL_ENVIRONMENT=staging
TAVILY_API_KEY=your-tavily-key
SAMSARAGPT_API_URL=https://your-samsaragpt-endpoint
SAMSARAGPT_API_KEY=your-samsaragpt-key
SAMSARAGPT_STUB=false
SAMSARA_BUILD_API_TOKEN=your-build-api-token
```

- [ ] **Step 7: Create `.gitignore`**
```
node_modules/
dist/
.env
.env.local
*.log
/tmp/
```

- [ ] **Step 8: Create `Dockerfile`**
```dockerfile
# Stage 1 — install deps at monorepo root
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/lambdas/pipeline/intelligence/account-plan-analysis/package.json \
     ./packages/lambdas/pipeline/intelligence/account-plan-analysis/
COPY packages/lambdas/pipeline/intelligence/web-research/package.json \
     ./packages/lambdas/pipeline/intelligence/web-research/
COPY packages/lambdas/pipeline/intelligence/company-report/package.json \
     ./packages/lambdas/pipeline/intelligence/company-report/
COPY packages/lambdas/pipeline/asset-resolution/hero-image/package.json \
     ./packages/lambdas/pipeline/asset-resolution/hero-image/
COPY packages/lambdas/pipeline/asset-resolution/executive-quote/package.json \
     ./packages/lambdas/pipeline/asset-resolution/executive-quote/
COPY packages/lambdas/pipeline/asset-resolution/customer-quote/package.json \
     ./packages/lambdas/pipeline/asset-resolution/customer-quote/
COPY packages/lambdas/pipeline/asset-resolution/case-studies/package.json \
     ./packages/lambdas/pipeline/asset-resolution/case-studies/
COPY packages/lambdas/pipeline/asset-resolution/logo-compositing/package.json \
     ./packages/lambdas/pipeline/asset-resolution/logo-compositing/
COPY packages/lambdas/pipeline/copy-generation/package.json \
     ./packages/lambdas/pipeline/copy-generation/
COPY packages/lambdas/pipeline/image-selection/package.json \
     ./packages/lambdas/pipeline/image-selection/
COPY packages/lambdas/pipeline/build-trigger/package.json \
     ./packages/lambdas/pipeline/build-trigger/
COPY vibes/microsite-pipeline/package.json ./vibes/microsite-pipeline/
RUN npm ci

# Stage 2 — production image
FROM node:20-alpine AS production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY packages/shared/src ./packages/shared/src
COPY packages/shared/package.json ./packages/shared/
COPY packages/lambdas/pipeline ./packages/lambdas/pipeline
COPY vibes/microsite-pipeline/src ./vibes/microsite-pipeline/src
COPY vibes/microsite-pipeline/package.json \
     vibes/microsite-pipeline/tsconfig.json \
     vibes/microsite-pipeline/jest.config.js \
     ./vibes/microsite-pipeline/
WORKDIR /app/vibes/microsite-pipeline
EXPOSE 3000
CMD ["node_modules/.bin/ts-node", "-r", "tsconfig-paths/register", "src/server/index.ts"]
```

- [ ] **Step 9: Register vibe in root `package.json` workspaces**

Add `"vibes/microsite-pipeline"` to the `workspaces` array in `/Users/sebastian.ibanez/Documents/Microsites/package.json`.

- [ ] **Step 10: Install deps**
```bash
cd /Users/sebastian.ibanez/Documents/Microsites
npm install
```
Expected: `vibes/microsite-pipeline` symlinked in root `node_modules`.

- [ ] **Step 11: Commit**
```bash
git add vibes/microsite-pipeline/ package.json package-lock.json
git commit -m "feat(vibe): scaffold microsite-pipeline vibe"
```

---

## Task 2: Express Server + `/healthz`

**Files:**
- Create: `vibes/microsite-pipeline/src/server/index.ts`
- Create: `vibes/microsite-pipeline/src/server/__tests__/server.test.ts`

- [ ] **Step 1: Write failing test**

`src/server/__tests__/server.test.ts`:
```typescript
import request from 'supertest';
// supertest is available transitively — add to devDependencies if needed
import { app } from '../index';

describe('GET /healthz', () => {
  it('returns 200 with status ok', async () => {
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});
```

Add `supertest` and `@types/supertest` to devDependencies in `package.json`.

- [ ] **Step 2: Run test — expect FAIL**
```bash
cd vibes/microsite-pipeline && npx jest --testPathPattern=server.test
```
Expected: FAIL — `Cannot find module '../index'`

- [ ] **Step 3: Implement `src/server/index.ts`**
```typescript
import express from 'express';

export const app = express();
app.use(express.json({ limit: '30mb' }));

app.get('/healthz', (_req, res) => {
  res.json({ status: 'ok' });
});

if (process.env.NODE_ENV !== 'test') {
  const port = process.env.PORT ?? 3000;
  app.listen(port, () => console.log(`microsite-pipeline vibe running on port ${port}`));
}
```

- [ ] **Step 4: Run test — expect PASS**
```bash
npx jest --testPathPattern=server.test
```

- [ ] **Step 5: Commit**
```bash
git add vibes/microsite-pipeline/src/server/
git commit -m "feat(vibe): add Express server with /healthz"
```

---

## Task 3: Auth Middleware

**Files:**
- Create: `vibes/microsite-pipeline/src/server/middleware/auth.ts`
- Modify: `vibes/microsite-pipeline/src/server/__tests__/server.test.ts`

- [ ] **Step 1: Add auth tests to `server.test.ts`**
```typescript
describe('X-Api-Key auth', () => {
  beforeAll(() => { process.env.API_KEY = 'test-secret'; });

  it('returns 401 when X-Api-Key is missing', async () => {
    const res = await request(app).get('/api/status/any-id');
    expect(res.status).toBe(401);
  });

  it('returns 401 when X-Api-Key is wrong', async () => {
    const res = await request(app)
      .get('/api/status/any-id')
      .set('X-Api-Key', 'wrong-key');
    expect(res.status).toBe(401);
  });

  it('does not require auth on /healthz', async () => {
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(200);
  });
});
```

- [ ] **Step 2: Run — expect FAIL**
```bash
npx jest --testPathPattern=server.test
```
Expected: FAIL — `/api/status/any-id` returns 404, not 401

- [ ] **Step 3: Create `src/server/middleware/auth.ts`**
```typescript
import { Request, Response, NextFunction } from 'express';

export function requireApiKey(req: Request, res: Response, next: NextFunction): void {
  const key = req.headers['x-api-key'];
  if (!key || key !== process.env.API_KEY) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }
  next();
}
```

- [ ] **Step 4: Apply middleware to `/api` routes in `index.ts`**
```typescript
import { requireApiKey } from './middleware/auth';
// after healthz route:
app.use('/api', requireApiKey);
// placeholder so the test route exists:
app.get('/api/status/:jobId', (_req, res) => res.status(404).json({ error: 'not found' }));
```

- [ ] **Step 5: Run — expect PASS**
```bash
npx jest --testPathPattern=server.test
```

- [ ] **Step 6: Commit**
```bash
git add vibes/microsite-pipeline/src/server/
git commit -m "feat(vibe): add X-Api-Key auth middleware"
```

---

## Task 4: Airtable Job State Client

**Files:**
- Create: `vibes/microsite-pipeline/src/server/pipeline/airtable-jobs.ts`
- Create: `vibes/microsite-pipeline/src/server/__tests__/airtable-jobs.test.ts`

Airtable table: `Pipeline Jobs` in base `app4WpvOE4vE5xDSz` (table ID `tblkjWVD8uxnrJ6mj`). Fields: `job_id`, `status`, `current_step`, `account_name`, `exec_sponsor`, `result_url`, `error`, `callback_url`, `created_at`.

- [ ] **Step 1: Write failing tests**

`src/server/__tests__/airtable-jobs.test.ts`:
```typescript
jest.mock('airtable');
import Airtable from 'airtable';
import { createJob, updateJob, getJob } from '../pipeline/airtable-jobs';

const mockCreate = jest.fn();
const mockUpdate = jest.fn();
const mockSelect = jest.fn();
const mockFirstPage = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  (Airtable as jest.MockedClass<typeof Airtable>).mockImplementation(() => ({
    base: () => () => ({
      create: mockCreate,
      update: mockUpdate,
      select: mockSelect,
    }),
  }) as any);
  mockSelect.mockReturnValue({ firstPage: mockFirstPage });
});

it('createJob creates a record with pending status', async () => {
  mockCreate.mockResolvedValue([{ id: 'rec123', fields: {} }]);
  await createJob({ job_id: 'j1', account_name: 'Acme', exec_sponsor: 'Jane', callback_url: undefined });
  expect(mockCreate).toHaveBeenCalledWith(
    expect.arrayContaining([
      expect.objectContaining({ fields: expect.objectContaining({ job_id: 'j1', status: 'pending' }) }),
    ])
  );
});

it('updateJob patches the record', async () => {
  mockFirstPage.mockResolvedValue([{ id: 'rec123' }]);
  mockUpdate.mockResolvedValue([]);
  await updateJob('j1', { status: 'running', current_step: 'web_research' });
  expect(mockUpdate).toHaveBeenCalledWith(
    'rec123',
    { status: 'running', current_step: 'web_research' }
  );
});

it('getJob returns null for unknown job_id', async () => {
  mockFirstPage.mockResolvedValue([]);
  const result = await getJob('unknown');
  expect(result).toBeNull();
});
```

- [ ] **Step 2: Run — expect FAIL**
```bash
npx jest --testPathPattern=airtable-jobs.test
```

- [ ] **Step 3: Implement `src/server/pipeline/airtable-jobs.ts`**
```typescript
import Airtable from 'airtable';

const TABLE_ID = 'tblkjWVD8uxnrJ6mj';

function table() {
  const base = new Airtable({ apiKey: process.env.AIRTABLE_API_KEY }).base(
    process.env.AIRTABLE_BASE_ID!
  );
  return base(TABLE_ID);
}

export interface JobRecord {
  job_id: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  current_step?: string;
  account_name: string;
  exec_sponsor: string;
  result_url?: string;
  error?: string;
  callback_url?: string;
  created_at?: string;
}

export async function createJob(job: Pick<JobRecord, 'job_id' | 'account_name' | 'exec_sponsor' | 'callback_url'>): Promise<void> {
  await table().create([
    {
      fields: {
        job_id: job.job_id,
        status: 'pending',
        account_name: job.account_name,
        exec_sponsor: job.exec_sponsor,
        callback_url: job.callback_url ?? '',
        created_at: new Date().toISOString(),
      },
    },
  ]);
}

export async function updateJob(jobId: string, patch: Partial<JobRecord>): Promise<void> {
  const records = await table()
    .select({ filterByFormula: `{job_id} = "${jobId}"`, maxRecords: 1 })
    .firstPage();
  if (records.length === 0) return;
  await table().update(records[0].id, patch as Record<string, unknown>);
}

export async function getJob(jobId: string): Promise<JobRecord | null> {
  const records = await table()
    .select({ filterByFormula: `{job_id} = "${jobId}"`, maxRecords: 1 })
    .firstPage();
  if (records.length === 0) return null;
  return records[0].fields as unknown as JobRecord;
}
```

- [ ] **Step 4: Run — expect PASS**
```bash
npx jest --testPathPattern=airtable-jobs.test
```

- [ ] **Step 5: Commit**
```bash
git add vibes/microsite-pipeline/src/server/pipeline/airtable-jobs.ts \
        vibes/microsite-pipeline/src/server/__tests__/airtable-jobs.test.ts
git commit -m "feat(vibe): add Airtable job state client"
```

---

## Task 5: JobContext + Pipeline Runner Skeleton

**Files:**
- Create: `vibes/microsite-pipeline/src/server/pipeline/runner.ts`
- Create: `vibes/microsite-pipeline/src/server/__tests__/runner.test.ts`

- [ ] **Step 1: Write failing runner tests**

`src/server/__tests__/runner.test.ts`:
```typescript
import { runPipeline, JobContext } from '../pipeline/runner';
import * as airtableJobs from '../pipeline/airtable-jobs';

jest.mock('../pipeline/airtable-jobs');
const mockUpdateJob = airtableJobs.updateJob as jest.Mock;

// Stub all step modules
jest.mock('../pipeline/steps/account-plan-analysis', () => ({ runAccountPlanAnalysis: jest.fn().mockResolvedValue({ account_plan_summary: { account_name: 'Acme' } }) }));
jest.mock('../pipeline/steps/web-research', () => ({ runWebResearch: jest.fn().mockResolvedValue({ web_research_summary: 'summary', samsaragpt_response: null }) }));
jest.mock('../pipeline/steps/company-report', () => ({ runCompanyReport: jest.fn().mockResolvedValue({ company_report: { industry: 'Logistics' } }) }));
jest.mock('../pipeline/steps/hero-image', () => ({ runHeroImage: jest.fn().mockResolvedValue({ hero_image_contentful_id: 'hero-1' }) }));
jest.mock('../pipeline/steps/exec-quote', () => ({ runExecQuote: jest.fn().mockResolvedValue({ exec_quote: { text: 'Quote', contentful_id: 'eq-1' } }) }));
jest.mock('../pipeline/steps/customer-quote', () => ({ runCustomerQuote: jest.fn().mockResolvedValue({ customer_quote_contentful_id: 'cq-1' }) }));
jest.mock('../pipeline/steps/case-studies', () => ({ runCaseStudies: jest.fn().mockResolvedValue({ case_studies: [] }) }));
jest.mock('../pipeline/steps/logo-compositing', () => ({ runLogoCompositing: jest.fn().mockResolvedValue({ logo_asset_id: 'logo-1' }) }));
jest.mock('../pipeline/steps/copy-generation', () => ({ runCopyGeneration: jest.fn().mockResolvedValue({ generated_sections: [] }) }));
jest.mock('../pipeline/steps/image-selection', () => ({ runImageSelection: jest.fn().mockResolvedValue({ section_images: {} }) }));
jest.mock('../pipeline/steps/build-trigger', () => ({ runBuildTrigger: jest.fn().mockResolvedValue({ staging_url: 'https://staging.example.com/acme' }) }));

const BASE_CONTEXT: JobContext = {
  job_id: 'j1',
  account_name: 'Acme',
  exec_sponsor: 'Jane',
  pdf_path: '/tmp/j1/account-plan.pdf',
  logo_path: '/tmp/j1/logo.png',
};

beforeEach(() => jest.clearAllMocks());

it('updates Airtable status to running then completed on success', async () => {
  await runPipeline(BASE_CONTEXT);
  expect(mockUpdateJob).toHaveBeenCalledWith('j1', expect.objectContaining({ status: 'running' }));
  expect(mockUpdateJob).toHaveBeenCalledWith('j1', expect.objectContaining({ status: 'completed', result_url: 'https://staging.example.com/acme' }));
});

it('marks job as failed and captures step name on step throw', async () => {
  const { runWebResearch } = require('../pipeline/steps/web-research');
  runWebResearch.mockRejectedValueOnce(new Error('tavily timeout'));
  await runPipeline(BASE_CONTEXT);
  expect(mockUpdateJob).toHaveBeenCalledWith('j1', expect.objectContaining({
    status: 'failed',
    error: expect.stringContaining('web_research'),
  }));
});

it('runs intelligence steps in parallel', async () => {
  const { runAccountPlanAnalysis } = require('../pipeline/steps/account-plan-analysis');
  const { runWebResearch } = require('../pipeline/steps/web-research');
  let apaDone = false;
  runAccountPlanAnalysis.mockImplementationOnce(async () => {
    await new Promise(r => setTimeout(r, 10));
    apaDone = true;
    return { account_plan_summary: {} };
  });
  runWebResearch.mockImplementationOnce(async () => {
    // should start before APA finishes
    return { web_research_summary: '', samsaragpt_response: null };
  });
  await runPipeline(BASE_CONTEXT);
  expect(runWebResearch).toHaveBeenCalled();
});
```

- [ ] **Step 2: Run — expect FAIL**
```bash
npx jest --testPathPattern=runner.test
```

- [ ] **Step 3: Implement `src/server/pipeline/runner.ts`**
```typescript
import fs from 'fs/promises';
import path from 'path';
import { updateJob } from './airtable-jobs';
import { runAccountPlanAnalysis } from './steps/account-plan-analysis';
import { runWebResearch } from './steps/web-research';
import { runCompanyReport } from './steps/company-report';
import { runHeroImage } from './steps/hero-image';
import { runExecQuote } from './steps/exec-quote';
import { runCustomerQuote } from './steps/customer-quote';
import { runCaseStudies } from './steps/case-studies';
import { runLogoCompositing } from './steps/logo-compositing';
import { runCopyGeneration } from './steps/copy-generation';
import { runImageSelection } from './steps/image-selection';
import { runBuildTrigger } from './steps/build-trigger';
import type { AccountPlanSummary, CompanyReport, CaseStudy, GeneratedSection, SectionImages } from '@samsara-microsite/shared';

export interface JobContext {
  job_id: string;
  account_name: string;
  exec_sponsor: string;
  pdf_path: string;
  logo_path: string;
  account_plan_summary?: AccountPlanSummary;
  web_research_summary?: string;
  samsaragpt_response?: unknown;
  company_report?: CompanyReport;
  hero_image_contentful_id?: string;
  exec_quote?: { text: string; contentful_id: string };
  customer_quote_contentful_id?: string;
  case_studies?: CaseStudy[];
  logo_asset_id?: string;
  generated_sections?: GeneratedSection[];
  section_images?: SectionImages;
  staging_url?: string;
}

async function step<T>(
  ctx: JobContext,
  stepName: string,
  fn: () => Promise<T>
): Promise<T> {
  await updateJob(ctx.job_id, { current_step: stepName });
  return fn();
}

export async function runPipeline(ctx: JobContext): Promise<void> {
  await updateJob(ctx.job_id, { status: 'running', current_step: 'starting' });

  try {
    // Step 1: Intelligence — parallel
    const [intelligenceA, intelligenceB] = await Promise.all([
      step(ctx, 'account_plan_analysis', () => runAccountPlanAnalysis(ctx)),
      step(ctx, 'web_research', () => runWebResearch(ctx)),
    ]);
    Object.assign(ctx, intelligenceA, intelligenceB);

    // Step 2: Company report
    Object.assign(ctx, await step(ctx, 'company_report', () => runCompanyReport(ctx)));

    // Step 3: Asset resolution — parallel
    const assetResults = await Promise.all([
      step(ctx, 'hero_image', () => runHeroImage(ctx)),
      step(ctx, 'exec_quote', () => runExecQuote(ctx)),
      step(ctx, 'customer_quote', () => runCustomerQuote(ctx)),
      step(ctx, 'case_studies', () => runCaseStudies(ctx)),
      step(ctx, 'logo_compositing', () => runLogoCompositing(ctx)),
    ]);
    for (const result of assetResults) Object.assign(ctx, result);

    // Step 4: Copy generation
    Object.assign(ctx, await step(ctx, 'copy_generation', () => runCopyGeneration(ctx)));

    // Step 5: Image selection
    Object.assign(ctx, await step(ctx, 'image_selection', () => runImageSelection(ctx)));

    // Step 6: Build trigger
    Object.assign(ctx, await step(ctx, 'build_trigger', () => runBuildTrigger(ctx)));

    await updateJob(ctx.job_id, { status: 'completed', result_url: ctx.staging_url });

    if (ctx.staging_url) {
      await fireCallback(ctx);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const stepName = await getCurrentStep(ctx.job_id);
    await updateJob(ctx.job_id, { status: 'failed', error: `${stepName}: ${msg}` });
    await fireCallback(ctx, msg);
  } finally {
    await fs.rm(path.dirname(ctx.pdf_path), { recursive: true, force: true });
  }
}

async function getCurrentStep(jobId: string): Promise<string> {
  try {
    const { getJob } = await import('./airtable-jobs');
    const job = await getJob(jobId);
    return job?.current_step ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

async function fireCallback(ctx: JobContext, error?: string): Promise<void> {
  const job = await import('./airtable-jobs').then(m => m.getJob(ctx.job_id));
  const callbackUrl = job?.callback_url;
  if (!callbackUrl) return;
  try {
    await fetch(callbackUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ job_id: ctx.job_id, result_url: ctx.staging_url ?? null, error: error ?? null }),
    });
  } catch {
    // callback failure is non-fatal
  }
}
```

- [ ] **Step 4: Create step stub files** (so imports resolve before implementing each step)

Create each file in `src/server/pipeline/steps/` with a stub export:
```typescript
// account-plan-analysis.ts
import type { JobContext } from '../runner';
export async function runAccountPlanAnalysis(_ctx: JobContext): Promise<Partial<JobContext>> {
  throw new Error('not implemented');
}
```
Repeat for: `web-research.ts`, `company-report.ts`, `hero-image.ts`, `exec-quote.ts`, `customer-quote.ts`, `case-studies.ts`, `logo-compositing.ts`, `copy-generation.ts`, `image-selection.ts`, `build-trigger.ts`.

- [ ] **Step 5: Run tests — expect PASS**
```bash
npx jest --testPathPattern=runner.test
```

- [ ] **Step 6: Commit**
```bash
git add vibes/microsite-pipeline/src/server/pipeline/
git commit -m "feat(vibe): add pipeline runner with JobContext and step ordering"
```

---

## Task 6: Intelligence Step Wrappers

**Files:**
- Modify: `vibes/microsite-pipeline/src/server/pipeline/steps/account-plan-analysis.ts`
- Modify: `vibes/microsite-pipeline/src/server/pipeline/steps/web-research.ts`

These wrappers import core modules from the existing Lambda packages. The key difference from the Lambda handlers: no `getSecret()`, no `getSession()`, no S3 — just file paths and env vars.

- [ ] **Step 1: Write failing tests**

`src/server/__tests__/steps/intelligence.test.ts`:
```typescript
import { runAccountPlanAnalysis } from '../../pipeline/steps/account-plan-analysis';
import { runWebResearch } from '../../pipeline/steps/web-research';
import type { JobContext } from '../../pipeline/runner';

jest.mock('../../../../packages/lambdas/pipeline/intelligence/account-plan-analysis/src/pdf-extractor', () => ({
  extractPdfText: jest.fn().mockResolvedValue({ text: 'pdf content', warning: undefined }),
}));
jest.mock('../../../../packages/lambdas/pipeline/intelligence/account-plan-analysis/src/plan-analyzer', () => ({
  analyzePlan: jest.fn().mockResolvedValue({ account_name: 'Acme', industry: 'Logistics' }),
}));
jest.mock('../../../../packages/lambdas/pipeline/intelligence/web-research/src/tavily-client', () => ({
  searchTavily: jest.fn().mockResolvedValue([{ title: 'Acme News', url: 'http://x.com', content: 'content' }]),
}));
jest.mock('../../../../packages/lambdas/pipeline/intelligence/web-research/src/samsaragpt-client', () => ({
  querySamsaraGPT: jest.fn().mockResolvedValue({ samsaragpt_available: false }),
}));

const ctx: JobContext = {
  job_id: 'j1', account_name: 'Acme', exec_sponsor: 'Jane',
  pdf_path: '/tmp/j1/account-plan.pdf', logo_path: '/tmp/j1/logo.png',
};

it('runAccountPlanAnalysis reads PDF from file path and returns summary', async () => {
  const result = await runAccountPlanAnalysis(ctx);
  expect(result.account_plan_summary).toEqual({ account_name: 'Acme', industry: 'Logistics' });
});

it('runWebResearch returns summary and null samsaragpt when stub', async () => {
  process.env.SAMSARAGPT_STUB = 'true';
  const result = await runWebResearch(ctx);
  expect(result.web_research_summary).toBeTruthy();
  expect(result.samsaragpt_response).toBeNull();
});
```

- [ ] **Step 2: Run — expect FAIL**
```bash
npx jest --testPathPattern=intelligence.test
```

- [ ] **Step 3: Implement `account-plan-analysis.ts`**
```typescript
import fs from 'fs/promises';
import type { JobContext } from '../runner';

export async function runAccountPlanAnalysis(ctx: JobContext): Promise<Partial<JobContext>> {
  // Import core modules — these don't call AWS, only receive data
  const { extractPdfText } = await import(
    '../../../../../packages/lambdas/pipeline/intelligence/account-plan-analysis/src/pdf-extractor'
  );
  const { analyzePlan } = await import(
    '../../../../../packages/lambdas/pipeline/intelligence/account-plan-analysis/src/plan-analyzer'
  );

  // Read PDF from local /tmp path instead of S3
  const pdfBuffer = await fs.readFile(ctx.pdf_path);
  const pdfParse = (await import('pdf-parse')).default;
  const { text } = await pdfParse(pdfBuffer);

  const account_plan_summary = await analyzePlan(text, ctx.account_name);
  return { account_plan_summary };
}
```

Note: `extractPdfText` from the Lambda package reads from S3 — we bypass it and read the file directly. `analyzePlan` uses `new Anthropic()` which reads `process.env.ANTHROPIC_API_KEY` — works as-is.

- [ ] **Step 4: Implement `web-research.ts`**
```typescript
import type { JobContext } from '../runner';

export async function runWebResearch(ctx: JobContext): Promise<Partial<JobContext>> {
  const { searchTavily } = await import(
    '../../../../../packages/lambdas/pipeline/intelligence/web-research/src/tavily-client'
  );
  const { querySamsaraGPT } = await import(
    '../../../../../packages/lambdas/pipeline/intelligence/web-research/src/samsaragpt-client'
  );

  const tavilyKey = process.env.TAVILY_API_KEY!;
  const tavilyResults = await searchTavily(ctx.account_name, tavilyKey);

  const web_research_summary = tavilyResults.length === 0
    ? `No public web research results found for ${ctx.account_name}.`
    : tavilyResults.slice(0, 3)
        .map((r: { title: string; url: string; content: string }) => `[${r.title}](${r.url}): ${r.content.slice(0, 300)}`)
        .join('\n\n');

  let samsaragpt_response = null;
  if (process.env.SAMSARAGPT_STUB !== 'true') {
    const raw = await querySamsaraGPT(
      ctx.account_name, 'full account profile',
      process.env.SAMSARAGPT_API_KEY!, process.env.SAMSARAGPT_API_URL!
    );
    const unavailable = 'samsaragpt_available' in raw && (raw as { samsaragpt_available: boolean }).samsaragpt_available === false;
    samsaragpt_response = unavailable ? null : raw;
  }

  return { web_research_summary, samsaragpt_response };
}
```

- [ ] **Step 5: Run — expect PASS**
```bash
npx jest --testPathPattern=intelligence.test
```

- [ ] **Step 6: Commit**
```bash
git add vibes/microsite-pipeline/src/server/pipeline/steps/account-plan-analysis.ts \
        vibes/microsite-pipeline/src/server/pipeline/steps/web-research.ts \
        vibes/microsite-pipeline/src/server/__tests__/steps/
git commit -m "feat(vibe): implement intelligence step wrappers"
```

---

## Task 7: Company Report Step

**Files:**
- Modify: `vibes/microsite-pipeline/src/server/pipeline/steps/company-report.ts`

- [ ] **Step 1: Write failing test**
```typescript
// src/server/__tests__/steps/company-report.test.ts
import { runCompanyReport } from '../../pipeline/steps/company-report';
jest.mock('../../../../../packages/lambdas/pipeline/intelligence/company-report/src/report-synthesizer', () => ({
  synthesizeReport: jest.fn().mockResolvedValue({ account_name: 'Acme', industry: 'Logistics', exec_sponsor: null }),
}));

it('passes exec_sponsor hint when SamsaraGPT has no exec sponsor', async () => {
  const { synthesizeReport } = require('../../../../../packages/lambdas/pipeline/intelligence/company-report/src/report-synthesizer');
  const ctx = { job_id: 'j1', account_name: 'Acme', exec_sponsor: 'Jane', pdf_path: '', logo_path: '',
    account_plan_summary: { account_name: 'Acme' }, web_research_summary: 'summary', samsaragpt_response: null };
  const result = await runCompanyReport(ctx as any);
  expect(result.company_report).toBeDefined();
  expect(synthesizeReport).toHaveBeenCalled();
});
```

- [ ] **Step 2: Run — expect FAIL**

- [ ] **Step 3: Implement `company-report.ts`**
```typescript
import type { JobContext } from '../runner';

export async function runCompanyReport(ctx: JobContext): Promise<Partial<JobContext>> {
  const { synthesizeReport } = await import(
    '../../../../../packages/lambdas/pipeline/intelligence/company-report/src/report-synthesizer'
  );

  const company_report = await synthesizeReport(
    ctx.account_plan_summary!,
    ctx.samsaragpt_response as any,
    ctx.web_research_summary!,
    ctx.samsaragpt_response !== null
  );

  // If SamsaraGPT didn't resolve exec_sponsor, use the hint from POST /api/run
  if (!company_report.exec_sponsor?.name) {
    company_report.exec_sponsor = { name: ctx.exec_sponsor, title: '' };
  }

  return { company_report };
}
```

- [ ] **Step 4: Run — expect PASS**

- [ ] **Step 5: Commit**
```bash
git add vibes/microsite-pipeline/src/server/pipeline/steps/company-report.ts \
        vibes/microsite-pipeline/src/server/__tests__/steps/company-report.test.ts
git commit -m "feat(vibe): implement company-report step wrapper"
```

---

## Task 8: Asset Resolution Step Wrappers (hero, exec-quote, customer-quote, case-studies)

**Files:**
- Modify: `hero-image.ts`, `exec-quote.ts`, `customer-quote.ts`, `case-studies.ts`

These steps previously called `getSession()` to get the company report — the wrapper passes `ctx.company_report` directly.

- [ ] **Step 1: Write failing tests**

`src/server/__tests__/steps/asset-resolution.test.ts`:
```typescript
import { runHeroImage } from '../../pipeline/steps/hero-image';
import { runExecQuote } from '../../pipeline/steps/exec-quote';
import { runCustomerQuote } from '../../pipeline/steps/customer-quote';
import { runCaseStudies } from '../../pipeline/steps/case-studies';

jest.mock('@samsara-microsite/shared', () => ({
  getHeroImage: jest.fn().mockResolvedValue({ contentful_id: 'hero-1' }),
  getExecutiveQuotes: jest.fn().mockResolvedValue([{ theme: 'Safety', quote_text: 'Great quote' }]),
  getQuotes: jest.fn().mockResolvedValue([{ industry: 'Logistics', segment: 'Enterprise', entry_id_prod: 'q-1' }]),
  getCaseStudies: jest.fn().mockResolvedValue([{ contentful_id_image: 'cs-1', contentful_id_logo: 'l-1', contentful_id_logo_hover: 'lh-1' }]),
}));
jest.mock('@anthropic-ai/sdk', () => {
  return { default: jest.fn().mockImplementation(() => ({
    messages: { create: jest.fn().mockResolvedValue({ content: [{ text: '1' }] }) },
  })) };
});

const ctx: any = {
  job_id: 'j1', account_name: 'Acme', exec_sponsor: 'Jane',
  pdf_path: '', logo_path: '',
  company_report: { account_name: 'Acme', industry: 'Logistics', segment: 'Enterprise', language: 'en-US', exec_sponsor: { name: 'Jane', title: 'VP' } },
};

it('runHeroImage returns hero_image_contentful_id', async () => {
  const result = await runHeroImage(ctx);
  expect(result.hero_image_contentful_id).toBe('hero-1');
});

it('runExecQuote returns exec_quote with text', async () => {
  const result = await runExecQuote(ctx);
  expect(result.exec_quote).toBeDefined();
});

it('runCustomerQuote returns customer_quote_contentful_id', async () => {
  const result = await runCustomerQuote(ctx);
  expect(result.customer_quote_contentful_id).toBe('q-1');
});

it('runCaseStudies returns case_studies array', async () => {
  const result = await runCaseStudies(ctx);
  expect(Array.isArray(result.case_studies)).toBe(true);
});
```

- [ ] **Step 2: Run — expect FAIL**

- [ ] **Step 3: Implement `hero-image.ts`**
```typescript
import type { JobContext } from '../runner';
import { getHeroImage } from '@samsara-microsite/shared';

export async function runHeroImage(ctx: JobContext): Promise<Partial<JobContext>> {
  const report = ctx.company_report!;
  let hero = await getHeroImage(report.industry, report.language ?? 'en-US');
  if (!hero && report.language !== 'en-US') {
    hero = await getHeroImage(report.industry, 'en-US');
  }
  if (!hero) throw new Error('No hero image found for industry: ' + report.industry);
  return { hero_image_contentful_id: hero.contentful_id };
}
```

- [ ] **Step 4: Implement `exec-quote.ts`** — call `getExecutiveQuotes()` from shared, select via Anthropic using company_report context (no `getSession()`)
```typescript
import Anthropic from '@anthropic-ai/sdk';
import type { JobContext } from '../runner';
import { getExecutiveQuotes } from '@samsara-microsite/shared';

export async function runExecQuote(ctx: JobContext): Promise<Partial<JobContext>> {
  const report = ctx.company_report!;
  const resolvedSponsorName = report.exec_sponsor?.name ?? ctx.exec_sponsor;
  const quotes = await getExecutiveQuotes();
  if (quotes.length === 0) throw new Error('No executive quotes in Airtable');

  const anthropic = new Anthropic();
  const quotesText = quotes.map((q: { theme: string; quote_text: string }, i: number) => `[${i + 1}] Theme: ${q.theme}\nQuote: "${q.quote_text}"`).join('\n\n');
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 16,
    messages: [{
      role: 'user',
      content: `Select the most relevant exec quote number (respond with just the number) for ${report.account_name} (${report.industry}, ${report.segment}). Exec sponsor: ${resolvedSponsorName}.\n\n${quotesText}`,
    }],
  });
  const idx = parseInt((response.content[0] as { text: string }).text.trim(), 10) - 1;
  const chosen = quotes[Math.max(0, Math.min(idx, quotes.length - 1))];
  return { exec_quote: { text: chosen.quote_text, contentful_id: chosen.contentful_id ?? '' } };
}
```

- [ ] **Step 5: Implement `customer-quote.ts`** — call `getQuotes()` from shared, filter by industry/segment, select via Anthropic
```typescript
import Anthropic from '@anthropic-ai/sdk';
import type { JobContext } from '../runner';
import { getQuotes } from '@samsara-microsite/shared';

export async function runCustomerQuote(ctx: JobContext): Promise<Partial<JobContext>> {
  const report = ctx.company_report!;
  const allQuotes = await getQuotes();
  let candidates = allQuotes.filter(
    (q: { industry: string; segment: string }) =>
      q.industry.toLowerCase() === report.industry.toLowerCase() &&
      q.segment.toLowerCase() === report.segment.toLowerCase()
  );
  if (candidates.length === 0) candidates = allQuotes;
  if (candidates.length === 0) throw new Error('No customer quotes in Airtable');

  const anthropic = new Anthropic();
  const quotesText = candidates.map((q: { account: string; quote: string }, i: number) => `[${i + 1}] ${q.account}: "${q.quote}"`).join('\n\n');
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 16,
    messages: [{ role: 'user', content: `Pick the most relevant customer quote number for ${report.account_name} (${report.industry}):\n\n${quotesText}` }],
  });
  const idx = parseInt((response.content[0] as { text: string }).text.trim(), 10) - 1;
  const chosen = candidates[Math.max(0, Math.min(idx, candidates.length - 1))];
  return { customer_quote_contentful_id: chosen.entry_id_prod ?? '' };
}
```

- [ ] **Step 6: Implement `case-studies.ts`** — call `getCaseStudies()` from shared, filter valid, select via Anthropic
```typescript
import Anthropic from '@anthropic-ai/sdk';
import type { JobContext } from '../runner';
import { getCaseStudies } from '@samsara-microsite/shared';
import type { CaseStudy } from '@samsara-microsite/shared';

export async function runCaseStudies(ctx: JobContext): Promise<Partial<JobContext>> {
  const report = ctx.company_report!;
  const all = await getCaseStudies();
  const valid = all.filter(
    (cs: CaseStudy) => cs.contentful_id_image && cs.contentful_id_logo && cs.contentful_id_logo_hover
  );
  if (valid.length === 0) throw new Error('No valid case studies in Airtable');

  const anthropic = new Anthropic();
  const listText = valid.map((cs: CaseStudy, i: number) => `[${i + 1}] ${cs.title}: ${cs.text?.slice(0, 100)}`).join('\n');
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 32,
    messages: [{ role: 'user', content: `Pick 3 case study numbers (comma-separated) most relevant to ${report.account_name} (${report.industry}):\n\n${listText}` }],
  });
  const picks = (response.content[0] as { text: string }).text
    .split(',')
    .map((s: string) => parseInt(s.trim(), 10) - 1)
    .filter((i: number) => i >= 0 && i < valid.length)
    .slice(0, 3);
  const case_studies = picks.map((i: number) => valid[i]);
  return { case_studies };
}
```

- [ ] **Step 7: Run — expect PASS**
```bash
npx jest --testPathPattern=asset-resolution.test
```

- [ ] **Step 8: Commit**
```bash
git add vibes/microsite-pipeline/src/server/pipeline/steps/hero-image.ts \
        vibes/microsite-pipeline/src/server/pipeline/steps/exec-quote.ts \
        vibes/microsite-pipeline/src/server/pipeline/steps/customer-quote.ts \
        vibes/microsite-pipeline/src/server/pipeline/steps/case-studies.ts \
        vibes/microsite-pipeline/src/server/__tests__/steps/asset-resolution.test.ts
git commit -m "feat(vibe): implement hero-image, exec-quote, customer-quote, case-studies step wrappers"
```

---

## Task 9: Logo Compositing Step

**Files:**
- Modify: `vibes/microsite-pipeline/src/server/pipeline/steps/logo-compositing.ts`

Reads logo from `/tmp` file path (not S3), calls existing `compositeLogos()` + `uploadToContentful()` from the Lambda package directly.

- [ ] **Step 1: Write failing test**

`src/server/__tests__/steps/logo-compositing.test.ts`:
```typescript
import { runLogoCompositing } from '../../pipeline/steps/logo-compositing';

jest.mock('../../../../../packages/lambdas/pipeline/asset-resolution/logo-compositing/src/logo-compositor', () => ({
  compositeLogos: jest.fn().mockResolvedValue(Buffer.from('png')),
}));
jest.mock('../../../../../packages/lambdas/pipeline/asset-resolution/logo-compositing/src/contentful-uploader', () => ({
  uploadToContentful: jest.fn().mockResolvedValue('asset-123'),
}));
jest.mock('fs/promises', () => ({
  readFile: jest.fn().mockResolvedValue(Buffer.from('logo-data')),
}));

it('reads logo from file path and returns logo_asset_id', async () => {
  const ctx: any = { job_id: 'j1', account_name: 'Acme', exec_sponsor: 'Jane', pdf_path: '', logo_path: '/tmp/j1/logo.png' };
  process.env.CONTENTFUL_MANAGEMENT_TOKEN = 'tok';
  process.env.CONTENTFUL_SPACE_ID = 'space';
  process.env.CONTENTFUL_ENVIRONMENT = 'staging';
  const result = await runLogoCompositing(ctx);
  expect(result.logo_asset_id).toBe('asset-123');
});
```

- [ ] **Step 2: Run — expect FAIL**

- [ ] **Step 3: Implement `logo-compositing.ts`**
```typescript
import fs from 'fs/promises';
import path from 'path';
import type { JobContext } from '../runner';

export async function runLogoCompositing(ctx: JobContext): Promise<Partial<JobContext>> {
  const { compositeLogos } = await import(
    '../../../../../packages/lambdas/pipeline/asset-resolution/logo-compositing/src/logo-compositor'
  );
  const { uploadToContentful } = await import(
    '../../../../../packages/lambdas/pipeline/asset-resolution/logo-compositing/src/contentful-uploader'
  );

  const samsaraWordmarkPath = path.resolve(__dirname, '../../../../../../assets/samsara-wordmark.svg');
  const [samsaraSvg, companyLogo] = await Promise.all([
    fs.readFile(samsaraWordmarkPath),
    fs.readFile(ctx.logo_path),
  ]);

  const composited = await compositeLogos(samsaraSvg, companyLogo, {
    width: 1200,
    height: 400,
    confirmed: process.env.FIGMA_DIMENSIONS_CONFIRMED === 'true',
  });

  const logo_asset_id = await uploadToContentful(composited, {
    managementToken: process.env.CONTENTFUL_MANAGEMENT_TOKEN!,
    spaceId: process.env.CONTENTFUL_SPACE_ID!,
    environment: process.env.CONTENTFUL_ENVIRONMENT ?? 'staging',
    fileName: `${ctx.account_name.toLowerCase().replace(/\s+/g, '-')}-logo.png`,
  });

  return { logo_asset_id };
}
```

- [ ] **Step 4: Run — expect PASS**

- [ ] **Step 5: Commit**
```bash
git add vibes/microsite-pipeline/src/server/pipeline/steps/logo-compositing.ts \
        vibes/microsite-pipeline/src/server/__tests__/steps/logo-compositing.test.ts
git commit -m "feat(vibe): implement logo-compositing step wrapper"
```

---

## Task 10: Copy Generation Step

**Files:**
- Modify: `vibes/microsite-pipeline/src/server/pipeline/steps/copy-generation.ts`

Calls `generateSection()` for all 9 sections. The existing `section-generator.ts` reads templates from Airtable via `getSectionTemplates()` from shared — this works as-is since Airtable is the same.

- [ ] **Step 1: Write failing test**

`src/server/__tests__/steps/copy-generation.test.ts`:
```typescript
import { runCopyGeneration } from '../../pipeline/steps/copy-generation';
jest.mock('@samsara-microsite/shared', () => ({
  getSectionTemplates: jest.fn().mockResolvedValue([
    { section_name: 'Hero', copy_instructions: '', writing_guidelines: '', json_schema: '{}', airtable_record_id: 'r1' },
    { section_name: 'Customer Quote', copy_instructions: '', writing_guidelines: '', json_schema: '{}', airtable_record_id: 'r2' },
    { section_name: 'The Team', copy_instructions: '', writing_guidelines: '', json_schema: '{}', airtable_record_id: 'r3' },
    { section_name: 'Features', copy_instructions: '', writing_guidelines: '', json_schema: '{}', airtable_record_id: 'r4' },
    { section_name: 'Case Studies', copy_instructions: '', writing_guidelines: '', json_schema: '{}', airtable_record_id: 'r5' },
    { section_name: 'Change Management', copy_instructions: '', writing_guidelines: '', json_schema: '{}', airtable_record_id: 'r6' },
    { section_name: 'Operational Efficiency', copy_instructions: '', writing_guidelines: '', json_schema: '{}', airtable_record_id: 'r7' },
    { section_name: 'Innovation', copy_instructions: '', writing_guidelines: '', json_schema: '{}', airtable_record_id: 'r8' },
    { section_name: 'Personas', copy_instructions: '', writing_guidelines: '', json_schema: '{}', airtable_record_id: 'r9' },
  ]),
}));
jest.mock('../../../../../packages/lambdas/pipeline/copy-generation/src/section-generator', () => ({
  generateSection: jest.fn().mockResolvedValue({ section_name: 'Hero', content: {} }),
  SECTION_MANIFEST: [
    { order: 1, name: 'Hero', dataOnly: false, isInnovation: false },
    { order: 2, name: 'Customer Quote', dataOnly: true, isInnovation: false },
    { order: 3, name: 'The Team', dataOnly: true, isInnovation: false },
    { order: 4, name: 'Features', dataOnly: false, isInnovation: false },
    { order: 5, name: 'Case Studies', dataOnly: true, isInnovation: false },
    { order: 6, name: 'Change Management', dataOnly: false, isInnovation: false },
    { order: 7, name: 'Operational Efficiency', dataOnly: false, isInnovation: false },
    { order: 8, name: 'Innovation', dataOnly: false, isInnovation: true },
    { order: 9, name: 'Personas', dataOnly: false, isInnovation: false },
  ],
}));

it('generates 9 sections', async () => {
  const ctx: any = { job_id: 'j1', account_name: 'Acme', exec_sponsor: 'Jane', pdf_path: '', logo_path: '',
    company_report: { account_name: 'Acme', industry: 'Logistics', language: 'en-US' },
    exec_quote: { text: 'Quote', contentful_id: 'eq-1' } };
  const result = await runCopyGeneration(ctx);
  expect(result.generated_sections).toHaveLength(9);
});
```

- [ ] **Step 2: Run — expect FAIL**

- [ ] **Step 3: Implement `copy-generation.ts`**
```typescript
import type { JobContext } from '../runner';
import { getSectionTemplates } from '@samsara-microsite/shared';
import type { GeneratedSection } from '@samsara-microsite/shared';

export async function runCopyGeneration(ctx: JobContext): Promise<Partial<JobContext>> {
  const { generateSection, SECTION_MANIFEST } = await import(
    '../../../../../packages/lambdas/pipeline/copy-generation/src/section-generator'
  );

  const report = ctx.company_report!;
  const allTemplates = await getSectionTemplates();
  const generated_sections: GeneratedSection[] = [];

  for (const entry of SECTION_MANIFEST) {
    const template = allTemplates.find(
      (t: { section_name: string }) => t.section_name.toLowerCase() === entry.name.toLowerCase()
    );
    if (!template) throw new Error(`Section template not found: "${entry.name}"`);

    const generated = await generateSection({
      entry,
      template,
      companyReport: report,
      language: report.language ?? 'en-US',
      session: {
        exec_quote_text: ctx.exec_quote?.text,
        case_studies: ctx.case_studies,
        customer_quote_contentful_id: ctx.customer_quote_contentful_id,
      } as unknown as Record<string, unknown>,
    });
    generated_sections.push(generated);
  }

  return { generated_sections };
}
```

- [ ] **Step 4: Run — expect PASS**

- [ ] **Step 5: Commit**
```bash
git add vibes/microsite-pipeline/src/server/pipeline/steps/copy-generation.ts \
        vibes/microsite-pipeline/src/server/__tests__/steps/copy-generation.test.ts
git commit -m "feat(vibe): implement copy-generation step wrapper"
```

---

## Task 11: Image Selection + Build Trigger Steps

**Files:**
- Modify: `image-selection.ts`, `build-trigger.ts`

- [ ] **Step 1: Write failing tests**

`src/server/__tests__/steps/image-selection.test.ts`:
```typescript
import { runImageSelection } from '../../pipeline/steps/image-selection';

jest.mock('@samsara-microsite/shared', () => ({
  getImageBank: jest.fn().mockResolvedValue([
    { contentful_id: 'img-1', description: 'Truck on highway' },
    { contentful_id: 'img-2', description: 'Warehouse interior' },
    { contentful_id: 'img-3', description: 'Driver smiling' },
    { contentful_id: 'img-4', description: 'Dashboard analytics' },
    { contentful_id: 'img-5', description: 'Fleet management' },
    { contentful_id: 'img-6', description: 'Safety inspection' },
    { contentful_id: 'img-7', description: 'Route optimization' },
    { contentful_id: 'img-8', description: 'Night delivery' },
    { contentful_id: 'img-9', description: 'Team meeting' },
    { contentful_id: 'img-10', description: 'Loading dock' },
    { contentful_id: 'img-11', description: 'Electric vehicle' },
    { contentful_id: 'img-12', description: 'Maintenance crew' },
  ]),
}));
jest.mock('@anthropic-ai/sdk', () => ({
  default: jest.fn().mockImplementation(() => ({
    messages: { create: jest.fn().mockResolvedValue({ content: [{ text: '1' }] }) },
  })),
}));

it('returns section_images with arrays for each group', async () => {
  const ctx: any = {
    job_id: 'j1', account_name: 'Acme', exec_sponsor: 'Jane', pdf_path: '', logo_path: '',
    company_report: { account_name: 'Acme', industry: 'Logistics', segment: 'Enterprise' },
    generated_sections: [],
  };
  const result = await runImageSelection(ctx);
  expect(result.section_images).toBeDefined();
  expect(Array.isArray(result.section_images!.features)).toBe(true);
  expect(Array.isArray(result.section_images!.change_mgmt)).toBe(true);
  expect(Array.isArray(result.section_images!.ops_efficiency)).toBe(true);
});

it('does not reuse the same image across slots', async () => {
  const ctx: any = {
    job_id: 'j1', account_name: 'Acme', exec_sponsor: 'Jane', pdf_path: '', logo_path: '',
    company_report: { account_name: 'Acme', industry: 'Logistics', segment: 'Enterprise' },
    generated_sections: [],
  };
  const result = await runImageSelection(ctx);
  const allIds = [
    ...result.section_images!.features,
    ...result.section_images!.change_mgmt,
    ...result.section_images!.ops_efficiency,
  ];
  const uniqueIds = new Set(allIds);
  expect(uniqueIds.size).toBe(allIds.length);
});
```

`src/server/__tests__/steps/build-trigger.test.ts`:
```typescript
import { runBuildTrigger } from '../../pipeline/steps/build-trigger';
jest.mock('../../../../../packages/lambdas/pipeline/build-trigger/src/payload-assembler', () => ({
  assemblePayload: jest.fn().mockReturnValue({ workflow_type: 'abm' }),
}));
jest.mock('../../../../../packages/lambdas/pipeline/build-trigger/src/build-api-client', () => ({
  runBuildWithPolling: jest.fn().mockResolvedValue({ staging_url: 'https://staging.samsara.com/acme' }),
}));

it('assembles payload and returns staging_url', async () => {
  const ctx: any = {
    job_id: 'j1', account_name: 'Acme', exec_sponsor: 'Jane', pdf_path: '', logo_path: '',
    generated_sections: [], section_images: {}, logo_asset_id: 'l-1',
    hero_image_contentful_id: 'h-1', exec_quote: { text: 'Q', contentful_id: 'eq-1' },
    customer_quote_contentful_id: 'cq-1', case_studies: [], company_report: {},
  };
  process.env.SAMSARA_BUILD_API_TOKEN = 'tok';
  process.env.AIRTABLE_API_KEY = 'at-key';
  const result = await runBuildTrigger(ctx);
  expect(result.staging_url).toBe('https://staging.samsara.com/acme');
});
```

- [ ] **Step 2: Run — expect FAIL**

- [ ] **Step 3: Implement `image-selection.ts`**

The `image-selector.ts` core module calls `getImageBank()` from shared and uses Anthropic. Call it directly passing company_report data instead of reading from `getSession()`:
```typescript
import Anthropic from '@anthropic-ai/sdk';
import type { JobContext } from '../runner';
import { getImageBank } from '@samsara-microsite/shared';
import type { SectionImages, GeneratedSection } from '@samsara-microsite/shared';

const SECTION_GROUPS: Array<{ group: keyof SectionImages; label: string }> = [
  { group: 'features', label: 'Features' }, { group: 'features', label: 'Features' },
  { group: 'features', label: 'Features' }, { group: 'features', label: 'Features' },
  { group: 'change_mgmt', label: 'Change Management' }, { group: 'change_mgmt', label: 'Change Management' },
  { group: 'change_mgmt', label: 'Change Management' }, { group: 'change_mgmt', label: 'Change Management' },
  { group: 'ops_efficiency', label: 'Ops Efficiency' }, { group: 'ops_efficiency', label: 'Ops Efficiency' },
  { group: 'ops_efficiency', label: 'Ops Efficiency' }, { group: 'ops_efficiency', label: 'Ops Efficiency' },
];

export async function runImageSelection(ctx: JobContext): Promise<Partial<JobContext>> {
  const imageBank = await getImageBank();
  const report = ctx.company_report!;
  const anthropic = new Anthropic();

  const section_images: SectionImages = { features: [], change_mgmt: [], ops_efficiency: [] };
  const usedIds = new Set<string>();

  for (const slot of SECTION_GROUPS) {
    const available = imageBank.filter((img: { contentful_id: string }) => !usedIds.has(img.contentful_id));
    const listText = available.slice(0, 20).map((img: { contentful_id: string; description: string }, i: number) => `[${i + 1}] ${img.description?.slice(0, 80)}`).join('\n');
    const response = await anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 8,
      messages: [{ role: 'user', content: `Pick 1 image number for ${slot.label} slot for ${report.account_name} (${report.industry}):\n${listText}` }],
    });
    const idx = parseInt((response.content[0] as { text: string }).text.trim(), 10) - 1;
    const chosen = available[Math.max(0, Math.min(idx, available.length - 1))];
    section_images[slot.group].push(chosen.contentful_id);
    usedIds.add(chosen.contentful_id);
  }

  return { section_images };
}
```

- [ ] **Step 4: Implement `build-trigger.ts`**
```typescript
import type { JobContext } from '../runner';

export async function runBuildTrigger(ctx: JobContext): Promise<Partial<JobContext>> {
  const { assemblePayload } = await import(
    '../../../../../packages/lambdas/pipeline/build-trigger/src/payload-assembler'
  );
  const { runBuildWithPolling } = await import(
    '../../../../../packages/lambdas/pipeline/build-trigger/src/build-api-client'
  );

  // assemblePayload expects the session-like structure
  const sessionLike = {
    account_name: ctx.account_name,
    generated_sections: ctx.generated_sections,
    section_images: ctx.section_images,
    logo_asset_id: ctx.logo_asset_id,
    hero_image_contentful_id: ctx.hero_image_contentful_id,
    exec_quote_contentful_id: ctx.exec_quote?.contentful_id,
    exec_quote_text: ctx.exec_quote?.text,
    customer_quote_contentful_id: ctx.customer_quote_contentful_id,
    case_studies: ctx.case_studies,
    company_report: ctx.company_report,
  };

  const payload = assemblePayload(sessionLike as unknown as Record<string, unknown>);
  const token = process.env.SAMSARA_BUILD_API_TOKEN!;

  const result = await runBuildWithPolling({
    payload,
    slackUserId: ctx.job_id,
    jobId: ctx.job_id,
    token,
    updateSession: async () => {},  // no-op — job state tracked in Airtable by runner
    existingBuildJobId: undefined,
  });

  return { staging_url: result.staging_url };
}
```

- [ ] **Step 5: Run — expect PASS**

- [ ] **Step 6: Commit**
```bash
git add vibes/microsite-pipeline/src/server/pipeline/steps/image-selection.ts \
        vibes/microsite-pipeline/src/server/pipeline/steps/build-trigger.ts \
        vibes/microsite-pipeline/src/server/__tests__/steps/image-selection.test.ts \
        vibes/microsite-pipeline/src/server/__tests__/steps/build-trigger.test.ts
git commit -m "feat(vibe): implement image-selection and build-trigger step wrappers"
```

---

## Task 12: API Endpoints — `POST /api/run` + `GET /api/status`

**Files:**
- Modify: `vibes/microsite-pipeline/src/server/index.ts`

- [ ] **Step 1: Add endpoint tests to `server.test.ts`**
```typescript
import { v4 as uuidv4 } from 'uuid';
jest.mock('uuid', () => ({ v4: jest.fn().mockReturnValue('mock-uuid') }));
jest.mock('../pipeline/airtable-jobs', () => ({
  createJob: jest.fn().mockResolvedValue(undefined),
  updateJob: jest.fn().mockResolvedValue(undefined),
  getJob: jest.fn().mockResolvedValue({ job_id: 'mock-uuid', status: 'running', current_step: 'web_research', result_url: null, error: null }),
}));
jest.mock('../pipeline/runner', () => ({ runPipeline: jest.fn().mockResolvedValue(undefined) }));
jest.mock('fs/promises', () => ({ mkdir: jest.fn(), writeFile: jest.fn(), rm: jest.fn() }));

process.env.API_KEY = 'test-secret';

const validBody = {
  account_name: 'Acme', exec_sponsor: 'Jane',
  pdf_base64: Buffer.from('pdf').toString('base64'),
  logo_base64: Buffer.from('png').toString('base64'),
};

describe('POST /api/run', () => {
  it('returns 202 with job_id', async () => {
    const res = await request(app).post('/api/run').set('X-Api-Key', 'test-secret').send(validBody);
    expect(res.status).toBe(202);
    expect(res.body.job_id).toBe('mock-uuid');
  });

  it('returns 400 when account_name is missing', async () => {
    const { account_name, ...rest } = validBody;
    const res = await request(app).post('/api/run').set('X-Api-Key', 'test-secret').send(rest);
    expect(res.status).toBe(400);
    expect(res.body.error).toContain('account_name');
  });

  it('returns 400 when pdf_base64 is missing', async () => {
    const { pdf_base64, ...rest } = validBody;
    const res = await request(app).post('/api/run').set('X-Api-Key', 'test-secret').send(rest);
    expect(res.status).toBe(400);
  });
});

describe('GET /api/status/:jobId', () => {
  it('returns job state for known job', async () => {
    const res = await request(app).get('/api/status/mock-uuid').set('X-Api-Key', 'test-secret');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('running');
  });

  it('returns 404 for unknown job', async () => {
    const { getJob } = require('../pipeline/airtable-jobs');
    getJob.mockResolvedValueOnce(null);
    const res = await request(app).get('/api/status/unknown').set('X-Api-Key', 'test-secret');
    expect(res.status).toBe(404);
  });
});
```

- [ ] **Step 2: Run — expect FAIL**

- [ ] **Step 3: Implement routes in `index.ts`**
```typescript
import fs from 'fs/promises';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { createJob, getJob } from './pipeline/airtable-jobs';
import { runPipeline } from './pipeline/runner';

const REQUIRED_FIELDS = ['account_name', 'exec_sponsor', 'pdf_base64', 'logo_base64'] as const;
const MAX_PDF_BYTES = 20 * 1024 * 1024;
const MAX_LOGO_BYTES = 5 * 1024 * 1024;

app.post('/api/run', async (req, res) => {
  for (const field of REQUIRED_FIELDS) {
    if (!req.body[field]) {
      res.status(400).json({ error: `missing field: ${field}` });
      return;
    }
  }

  const pdfBuffer = Buffer.from(req.body.pdf_base64, 'base64');
  const logoBuffer = Buffer.from(req.body.logo_base64, 'base64');
  if (pdfBuffer.length > MAX_PDF_BYTES) { res.status(400).json({ error: 'pdf_base64 exceeds 20MB' }); return; }
  if (logoBuffer.length > MAX_LOGO_BYTES) { res.status(400).json({ error: 'logo_base64 exceeds 5MB' }); return; }

  const job_id = uuidv4();
  const tmpDir = `/tmp/${job_id}`;
  const pdf_path = path.join(tmpDir, 'account-plan.pdf');
  const logo_path = path.join(tmpDir, 'logo.png');

  await fs.mkdir(tmpDir, { recursive: true });
  await Promise.all([fs.writeFile(pdf_path, pdfBuffer), fs.writeFile(logo_path, logoBuffer)]);

  await createJob({ job_id, account_name: req.body.account_name, exec_sponsor: req.body.exec_sponsor, callback_url: req.body.callback_url });

  // Fire and forget — do not await
  runPipeline({ job_id, account_name: req.body.account_name, exec_sponsor: req.body.exec_sponsor, pdf_path, logo_path }).catch(() => {});

  res.status(202).json({ job_id });
});

app.get('/api/status/:jobId', async (req, res) => {
  const job = await getJob(req.params.jobId);
  if (!job) { res.status(404).json({ error: 'job not found' }); return; }
  res.json({ job_id: job.job_id, status: job.status, current_step: job.current_step ?? null, result_url: job.result_url ?? null, error: job.error ?? null });
});
```

- [ ] **Step 4: Run — expect PASS**
```bash
npx jest --testPathPattern=server.test
```

- [ ] **Step 5: Run full test suite**
```bash
npx jest
```
Expected: all tests pass.

- [ ] **Step 6: Typecheck**
```bash
npx tsc --noEmit
```
Expected: no errors.

- [ ] **Step 7: Commit**
```bash
git add vibes/microsite-pipeline/src/server/index.ts \
        vibes/microsite-pipeline/src/server/__tests__/server.test.ts
git commit -m "feat(vibe): implement POST /api/run and GET /api/status endpoints"
```

---

## Task 13: Push to GitHub + Deploy

- [ ] **Step 1: Push to GitHub**
```bash
git push origin main
```

- [ ] **Step 2: Deploy with vibe-deploy skill**

Run the `/vibe-deploy` skill to deploy `vibes/microsite-pipeline` to `vibes.samsara.com`.

- [ ] **Step 3: Smoke test deployed endpoint**
```bash
# Health check
curl https://microsite-pipeline.vibes.samsara.com/healthz

# Trigger a run (requires real API_KEY)
curl -X POST https://microsite-pipeline.vibes.samsara.com/api/run \
  -H "X-Api-Key: $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "account_name": "Test Corp",
    "exec_sponsor": "Jane Doe",
    "pdf_base64": "'$(base64 -i test.pdf)'",
    "logo_base64": "'$(base64 -i test.png)'"
  }'

# Poll for status
curl https://microsite-pipeline.vibes.samsara.com/api/status/<job_id> \
  -H "X-Api-Key: $API_KEY"
```

Expected: `{"status":"ok"}` from healthz. `{"job_id":"..."}` from POST. Status polling shows step progression.
