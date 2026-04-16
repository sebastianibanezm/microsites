# Phase 6: Selection Algorithms — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement all 6 asset resolution Lambdas (team, hero image, exec quote, customer quote, case studies, coordinated image selection) running in parallel Step Functions branches, with the waitForTaskToken human-in-the-loop pattern for missing team data.

**Architecture:** Step Functions AssetResolution Parallel state has 6 branches running simultaneously. Each branch is a separate Lambda. Image selection (the coordinated single-pass selector) runs AFTER copy generation (Phase 7), not in parallel — it's moved to a sequential step after CopyGeneration in the state machine to ensure section copy is ready for relevance scoring.

**Tech Stack:** @anthropic-ai/sdk, @aws-sdk/client-dynamodb (atomic ADD), airtable npm package, @aws-sdk/client-sfn (sendTaskSuccess), Jest

---

## Prerequisites

Phases 1–5 must be complete. Verify:

```bash
aws cloudformation describe-stacks --stack-name MicrositeAgentStack --query 'Stacks[0].StackStatus'
# Expected: "CREATE_COMPLETE" or "UPDATE_COMPLETE"
```

All of the following must exist:

- DynamoDB table: `microsite-sessions` — with `company_report` stored at `SESSION#<job_id>`
- DynamoDB table: `microsite-image-usage` — PK: `IMAGE#<airtable_record_id>`, field: `usage_count`
- Airtable base with tables: `image_bank`, `quotes`, `case_studies`, `hero_images`, `executive_quotes`
- Step Functions state machine with `AssetResolution` Parallel state stubs
- Secrets Manager secrets: `microsite/anthropic` (key: `api_key`), `microsite/airtable` (key: `api_key`, `base_id`), `microsite/samsaragpt` (key: `api_key`, `base_url`), `microsite/slack` (keys: `bot_token`, `signing_secret`)
- `packages/shared/src/airtable-client.ts` stub with: `getHeroImage`, `getExecutiveQuotes`, `getQuotes`, `getCaseStudies`, `getImageBank`

---

## File Map

```
packages/
  lambdas/
    pipeline/
      asset-resolution/
        team-resolution/
          src/
            index.ts                       ← CREATE: Lambda handler entry point
            team-resolver.ts               ← CREATE: team resolution logic
          tests/
            team-resolver.test.ts          ← CREATE
        hero-image/
          src/
            index.ts                       ← CREATE
            hero-selector.ts               ← CREATE
          tests/
            hero-selector.test.ts          ← CREATE
        executive-quote/
          src/
            index.ts                       ← CREATE
            exec-quote-selector.ts         ← CREATE
          tests/
            exec-quote-selector.test.ts    ← CREATE
        customer-quote/
          src/
            index.ts                       ← CREATE
            quote-selector.ts              ← CREATE
          tests/
            quote-selector.test.ts         ← CREATE
        case-studies/
          src/
            index.ts                       ← CREATE
            case-study-selector.ts         ← CREATE
          tests/
            case-study-selector.test.ts    ← CREATE
      image-selection/
        src/
          index.ts                         ← CREATE: Lambda handler entry point (sequential step)
          image-selector.ts                ← CREATE: coordinated single-pass selector
        tests/
          image-selector.test.ts           ← CREATE
  shared/
    src/
      airtable-client.ts                   ← MODIFY: implement stub methods
      types.ts                             ← MODIFY: add asset resolution types
```

---

## Task 1 — Extend shared types

**Files:** `packages/shared/src/types.ts`

- [ ] Add `CompanyReport` type (read from DynamoDB session):

```typescript
export interface CompanyReport {
  account_name: string;
  industry: string;
  segment: string;
  region: string;
  country: string;
  language: string;
  account_team: Array<{ name: string; title: string; email: string }>;
  exec_sponsor?: { name: string; title: string };
}
```

- [ ] Add `HeroImage` type:

```typescript
export interface HeroImage {
  industry: string;
  language: string;
  contentful_id: string;
}
```

- [ ] Add `ExecutiveQuote` type:

```typescript
export interface ExecutiveQuote {
  name: string;
  theme: string;
  quote_text: string;
}
```

- [ ] Add `CustomerQuote` type:

```typescript
export interface CustomerQuote {
  airtable_record_id: string;
  quote_text: string;
  company: string;
  industry: string;
  segment: string;
  country: string;
  contentful_id: string;
}
```

- [ ] Add `CaseStudy` type:

```typescript
export interface CaseStudy {
  airtable_record_id: string;
  company: string;
  metric_title: string;
  metric_value: string;
  url: string;
  contentful_id_image: string;
  contentful_id_logo: string;
  contentful_id_logo_hover: string;
}
```

- [ ] Add `ImageBankRecord` type:

```typescript
export interface ImageBankRecord {
  airtable_record_id: string;
  name: string;
  description: string;
  in_depth_description: string;
  contentful_id: string;
  batch?: string;
  specificity?: number;
}
```

- [ ] Add `AssetResolutionEvent` type (shape of event passed to each asset resolution Lambda by Step Functions):

```typescript
export interface AssetResolutionEvent {
  job_id: string;
  slack_user_id: string;
  slack_channel_id: string;
  taskToken?: string;  // present only for team-resolution when waitForTaskToken is used
}
```

- [ ] Add `SectionImages` type (grouped arrays — matches Phase 9 payload assembler):

```typescript
// Grouped arrays matching the JSON payload structure in Phase 9:
// features[0..3] → Features section positions 1-4
// change_mgmt[0..3] → Change Management section positions 1-4
// ops_efficiency[0..3] → Operational Efficiency section positions 1-4
export interface SectionImages {
  features: string[];       // 4 contentful_ids
  change_mgmt: string[];    // 4 contentful_ids
  ops_efficiency: string[]; // 4 contentful_ids
}
```

---

## Task 2 — Implement Airtable client

**Files:** `packages/shared/src/airtable-client.ts`

- [ ] Install dependency: `airtable`

- [ ] Implement module-level Airtable singleton (base loaded once per cold start):

```typescript
import Airtable from 'airtable';
import { getSecret } from './secrets';
import {
  HeroImage, ExecutiveQuote, CustomerQuote, CaseStudy, ImageBankRecord,
} from './types';

let _base: Airtable.Base | null = null;

async function getBase(): Promise<Airtable.Base> {
  if (!_base) {
    const { api_key, base_id } = await getSecret('microsite/airtable');
    Airtable.configure({ apiKey: api_key });
    _base = new Airtable().base(base_id);
  }
  return _base;
}
```

- [ ] Implement `getHeroImage(industry: string, language: string): Promise<HeroImage | null>`:
  - Filter formula: `AND({industry} = "${industry}", {language} = "${language}")`
  - Return first record as `HeroImage`, or `null` if none

- [ ] Implement `getExecutiveQuotes(): Promise<ExecutiveQuote[]>`:
  - Fetch all records from `executive_quotes` table
  - Return array of `ExecutiveQuote`

- [ ] Implement `getQuotes(): Promise<CustomerQuote[]>`:
  - Fetch all records from `quotes` table
  - Filter client-side: only records where `contentful_id` is non-empty
  - Return array of `CustomerQuote`

- [ ] Implement `getCaseStudies(): Promise<CaseStudy[]>`:
  - Fetch all records from `case_studies` table
  - Return array of `CaseStudy` (include records with empty contentful fields — callers filter)

- [ ] Implement `getImageBank(): Promise<ImageBankRecord[]>`:
  - Fetch all records from `image_bank` table
  - Filter client-side: only records where `contentful_id` is non-empty
  - Return array of `ImageBankRecord`

- [ ] All functions throw on Airtable API errors (never swallow).

**Tests:** `packages/shared/src/__tests__/airtable-client.test.ts`

- [ ] Mock the `airtable` module using `jest.mock`
- [ ] Test `getHeroImage` — returns correct record when match found, returns `null` when none
- [ ] Test `getExecutiveQuotes` — maps all fields correctly
- [ ] Test `getQuotes` — filters out records with empty `contentful_id`
- [ ] Test `getCaseStudies` — returns all records (no filtering)
- [ ] Test `getImageBank` — filters out records with empty `contentful_id`

---

## Task 3 — Team Resolution

### 3a. Write failing tests

**Files:** `packages/lambdas/pipeline/asset-resolution/team-resolution/tests/team-resolver.test.ts`

- [ ] Mock: `dynamodb-client` (`getSession`, `updateSession`), `slack-client` (`sendDM`, `sendProgressUpdate`), `@slack/web-api` (`users.info`), `@aws-sdk/client-sfn`

- [ ] Test: **both account_team and exec_sponsor present**
  - Setup: `getSession` returns session with `company_report.account_team` and `company_report.exec_sponsor`
  - `users.info` returns profile with email matching one account_team member
  - Assert: `updateSession` called with `team` field containing resolved members
  - Assert: `sendProgressUpdate` called with `"✅ Team and exec sponsor identified"`
  - Assert: function returns `{ status: 'resolved' }`

- [ ] Test: **exec_sponsor missing, account_team present**
  - Setup: `getSession` returns session with `company_report.account_team`, no `exec_sponsor`
  - Assert: `updateSession` called with `task_token` stored at correct DynamoDB path
  - Assert: `sendDM` called with message containing `"I couldn't find your exec sponsor automatically"`
  - Assert: function returns `{ status: 'waiting_for_token' }`

- [ ] Test: **both missing (SamsaraGPT unavailable fallback)**
  - Setup: `getSession` returns session with empty `company_report.account_team`
  - Assert: `sendDM` called requesting both team and exec sponsor
  - Assert: returns `{ status: 'waiting_for_token' }`

- [ ] Test: **Slack users.info email match**
  - Verify Person 1 is identified as the Slack initiator (email from `users.info` matched against `account_team` by email)

Run tests to confirm they fail:

```bash
cd packages/lambdas/pipeline/asset-resolution/team-resolution
npx jest
# Expected: all tests FAIL (implementation not yet written)
```

### 3b. Implement team-resolver.ts

**Files:** `packages/lambdas/pipeline/asset-resolution/team-resolution/src/team-resolver.ts`

- [ ] Implement `resolveTeam(event: AssetResolutionEvent & { taskToken: string }): Promise<{ status: 'resolved' | 'waiting_for_token' }>`:

```typescript
import { WebClient } from '@slack/web-api';
import { getSession, updateSession } from '../../../../shared/src/dynamodb-client';
import { sendDM, sendProgressUpdate } from '../../../../shared/src/slack-client';
import { getSecret } from '../../../../shared/src/secrets';
import { CompanyReport } from '../../../../shared/src/types';

export async function resolveTeam(event: {
  job_id: string;
  slack_user_id: string;
  slack_channel_id: string;
  taskToken: string;
}): Promise<{ status: 'resolved' | 'waiting_for_token' }> {
  const { job_id, slack_user_id, slack_channel_id, taskToken } = event;

  const session = await getSession(slack_user_id, job_id);
  if (!session) throw new Error(`Session not found: USER#${slack_user_id} SESSION#${job_id}`);

  const report: CompanyReport = session.company_report;

  // Resolve Person 1 = Slack initiator via users.info API
  const { bot_token } = await getSecret('microsite/slack');
  const slackClient = new WebClient(bot_token);
  const userInfo = await slackClient.users.info({ user: slack_user_id });
  const initiatorEmail = (userInfo.user as any)?.profile?.email ?? '';

  const person1 = report.account_team.find(
    (m) => m.email.toLowerCase() === initiatorEmail.toLowerCase()
  );

  const team = [
    ...(person1 ? [{ ...person1, is_initiator: true }] : []),
    ...report.account_team.filter((m) => m.email.toLowerCase() !== initiatorEmail.toLowerCase()),
  ];

  if (report.exec_sponsor && report.account_team.length > 0) {
    // Happy path: all data present
    await updateSession(slack_user_id, job_id, {
      team,
      exec_sponsor: report.exec_sponsor,
      step: 'asset_resolution',
    });
    await sendProgressUpdate(slack_channel_id, '✅', 'Team and exec sponsor identified');
    return { status: 'resolved' };
  }

  // Waiting path: store taskToken, ask user
  await updateSession(slack_user_id, job_id, {
    task_token: taskToken,
    step: 'awaiting_exec_sponsor',
    team,
  });

  const hasTeam = report.account_team.length > 0;
  const message = hasTeam
    ? "I couldn't find your exec sponsor automatically. Please reply with their full name and title (e.g. 'Jane Smith, VP of Operations')."
    : "I couldn't find your account team or exec sponsor automatically. Please reply with the exec sponsor's full name and title (e.g. 'Jane Smith, VP of Operations').";

  await sendDM(slack_channel_id, message);
  return { status: 'waiting_for_token' };
}
```

### 3c. Implement index.ts

**Files:** `packages/lambdas/pipeline/asset-resolution/team-resolution/src/index.ts`

- [ ] Implement Lambda handler:

```typescript
import { resolveTeam } from './team-resolver';
import { AssetResolutionEvent } from '../../../../shared/src/types';

// Step Functions passes taskToken via "Payload": { "taskToken.$": "$$.Task.Token" }
// HeartbeatSeconds: 600 is set in the ASL definition — not in this Lambda
export const handler = async (event: AssetResolutionEvent & { taskToken: string }) => {
  return resolveTeam(event);
};
```

### 3d. Pass team resolver tests

- [ ] Run tests and confirm all pass:

```bash
cd packages/lambdas/pipeline/asset-resolution/team-resolution
npx jest
# Expected: all tests PASS, 0 failures
```

---

## Task 4 — Hero Image Selection

### 4a. Write failing tests

**Files:** `packages/lambdas/pipeline/asset-resolution/hero-image/tests/hero-selector.test.ts`

- [ ] Mock: `airtable-client` (`getHeroImage`), `dynamodb-client` (`getSession`, `updateSession`), `slack-client` (`sendProgressUpdate`)

- [ ] Test: **exact match found**
  - Setup: `getSession` returns session with `company_report.industry = "Transportation & Logistics"`, `language = "en-US"`
  - `getHeroImage("Transportation & Logistics", "en-US")` returns a record with `contentful_id = "ct123"`
  - Assert: `updateSession` called with `{ hero_image_contentful_id: "ct123" }`
  - Assert: `sendProgressUpdate` called with `"✅ Hero image selected (Transportation & Logistics)"`

- [ ] Test: **no exact match, language fallback to en-US**
  - Setup: `getHeroImage("Transportation & Logistics", "es-MX")` returns `null`
  - `getHeroImage("Transportation & Logistics", "en-US")` returns record with `contentful_id = "ct456"`
  - Assert: `updateSession` called with `{ hero_image_contentful_id: "ct456" }`

- [ ] Test: **no match even with fallback**
  - Both `getHeroImage` calls return `null`
  - Assert: throws `Error` with message containing `"No hero image found for industry"`

Run tests to confirm they fail:

```bash
cd packages/lambdas/pipeline/asset-resolution/hero-image
npx jest
# Expected: all tests FAIL
```

### 4b. Implement hero-selector.ts

**Files:** `packages/lambdas/pipeline/asset-resolution/hero-image/src/hero-selector.ts`

- [ ] Implement `selectHeroImage(event: AssetResolutionEvent): Promise<{ contentful_id: string }>`:

```typescript
import { getHeroImage } from '../../../../shared/src/airtable-client';
import { getSession, updateSession } from '../../../../shared/src/dynamodb-client';
import { sendProgressUpdate } from '../../../../shared/src/slack-client';
import { AssetResolutionEvent, CompanyReport } from '../../../../shared/src/types';

export async function selectHeroImage(event: AssetResolutionEvent): Promise<{ contentful_id: string }> {
  const { job_id, slack_user_id, slack_channel_id } = event;

  const session = await getSession(slack_user_id, job_id);
  if (!session) throw new Error(`Session not found: USER#${slack_user_id} SESSION#${job_id}`);

  const report: CompanyReport = session.company_report;
  const { industry, language } = report;

  // Exact match first
  let hero = await getHeroImage(industry, language);

  // Language fallback
  if (!hero && language !== 'en-US') {
    hero = await getHeroImage(industry, 'en-US');
  }

  if (!hero) {
    throw new Error(`No hero image found for industry "${industry}" (language: ${language})`);
  }

  await updateSession(slack_user_id, job_id, {
    hero_image_contentful_id: hero.contentful_id,
  });

  await sendProgressUpdate(slack_channel_id, '✅', `Hero image selected (${industry})`);

  return { contentful_id: hero.contentful_id };
}
```

### 4c. Implement index.ts

**Files:** `packages/lambdas/pipeline/asset-resolution/hero-image/src/index.ts`

- [ ] Implement Lambda handler:

```typescript
import { selectHeroImage } from './hero-selector';
import { AssetResolutionEvent } from '../../../../shared/src/types';

export const handler = async (event: AssetResolutionEvent) => {
  return selectHeroImage(event);
};
```

### 4d. Pass hero selector tests

- [ ] Run tests and confirm all pass:

```bash
cd packages/lambdas/pipeline/asset-resolution/hero-image
npx jest
# Expected: all tests PASS, 0 failures
```

---

## Task 5 — Executive Quote Selection

### 5a. Write failing tests

**Files:** `packages/lambdas/pipeline/asset-resolution/executive-quote/tests/exec-quote-selector.test.ts`

- [ ] Mock: `airtable-client` (`getExecutiveQuotes`), `dynamodb-client` (`getSession`, `updateSession`), `slack-client` (`sendProgressUpdate`), `@anthropic-ai/sdk`

- [ ] Test: **Claude selects most relevant quote**
  - Setup: `getExecutiveQuotes` returns 8 quotes with varying themes
  - `getSession` returns session with a populated `company_report`
  - Mock Claude `messages.create` to return `{ selected_quote_text: "quote text here", rationale: "matches industry" }`
  - Assert: `updateSession` called with `{ exec_quote_text: "quote text here", exec_quote_rationale: "matches industry" }`
  - Assert: `sendProgressUpdate` called with `"✅ Executive quote selected"`
  - Assert: no `contentful_id` stored (exec quotes are text-only)

- [ ] Test: **Claude returns invalid JSON**
  - Mock Claude to return malformed response
  - Assert: throws `Error` with message containing `"Failed to parse Claude response"`

- [ ] Test: **Airtable returns empty list**
  - `getExecutiveQuotes` returns `[]`
  - Assert: throws `Error` with message containing `"No executive quotes available"`

Run tests to confirm they fail:

```bash
cd packages/lambdas/pipeline/asset-resolution/executive-quote
npx jest
# Expected: all tests FAIL
```

### 5b. Implement exec-quote-selector.ts

**Files:** `packages/lambdas/pipeline/asset-resolution/executive-quote/src/exec-quote-selector.ts`

- [ ] Implement `selectExecutiveQuote(event: AssetResolutionEvent): Promise<{ quote_text: string }>`:

```typescript
import Anthropic from '@anthropic-ai/sdk';
import { getExecutiveQuotes } from '../../../../shared/src/airtable-client';
import { getSession, updateSession } from '../../../../shared/src/dynamodb-client';
import { sendProgressUpdate } from '../../../../shared/src/slack-client';
import { getSecret } from '../../../../shared/src/secrets';
import { AssetResolutionEvent, CompanyReport, ExecutiveQuote } from '../../../../shared/src/types';

export async function selectExecutiveQuote(
  event: AssetResolutionEvent
): Promise<{ quote_text: string }> {
  const { job_id, slack_user_id, slack_channel_id } = event;

  const session = await getSession(slack_user_id, job_id);
  if (!session) throw new Error(`Session not found: USER#${slack_user_id} SESSION#${job_id}`);

  const report: CompanyReport = session.company_report;
  const quotes = await getExecutiveQuotes();

  if (quotes.length === 0) throw new Error('No executive quotes available in Airtable');

  const { api_key } = await getSecret('microsite/anthropic');
  const anthropic = new Anthropic({ apiKey: api_key });

  const quotesText = quotes
    .map((q, i) => `[${i + 1}] Theme: ${q.theme}\nQuote: "${q.quote_text}"`)
    .join('\n\n');

  const prompt = `You are selecting the most relevant executive quote for a sales microsite.

Company Profile:
- Account: ${report.account_name}
- Industry: ${report.industry}
- Segment: ${report.segment}
- Region: ${report.region}

Available executive quotes:
${quotesText}

Select the single most relevant quote given this company profile.
Respond with ONLY valid JSON in this exact shape:
{
  "selected_quote_text": "<exact quote text>",
  "rationale": "<one sentence explanation>"
}`;

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 512,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = (response.content[0] as { type: 'text'; text: string }).text.trim();

  let parsed: { selected_quote_text: string; rationale: string };
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Failed to parse Claude response for exec quote selection: ${text}`);
  }

  await updateSession(slack_user_id, job_id, {
    exec_quote_text: parsed.selected_quote_text,
    exec_quote_rationale: parsed.rationale,
  });

  await sendProgressUpdate(slack_channel_id, '✅', 'Executive quote selected');

  return { quote_text: parsed.selected_quote_text };
}
```

### 5c. Implement index.ts

**Files:** `packages/lambdas/pipeline/asset-resolution/executive-quote/src/index.ts`

- [ ] Implement Lambda handler:

```typescript
import { selectExecutiveQuote } from './exec-quote-selector';
import { AssetResolutionEvent } from '../../../../shared/src/types';

export const handler = async (event: AssetResolutionEvent) => {
  return selectExecutiveQuote(event);
};
```

### 5d. Pass exec quote tests

- [ ] Run tests and confirm all pass:

```bash
cd packages/lambdas/pipeline/asset-resolution/executive-quote
npx jest
# Expected: all tests PASS, 0 failures
```

---

## Task 6 — Customer Quote Selection

### 6a. Write failing tests

**Files:** `packages/lambdas/pipeline/asset-resolution/customer-quote/tests/quote-selector.test.ts`

- [ ] Mock: `airtable-client` (`getQuotes`), `dynamodb-client` (`getSession`, `updateSession`), `slack-client` (`sendProgressUpdate`), `@anthropic-ai/sdk`

- [ ] Test: **industry + segment match found, Claude selects top result**
  - Setup: `getQuotes` returns mix of quotes; some match `industry + segment`, others don't
  - Mock Claude to return `{ selected_contentful_id: "cq789" }`
  - Assert: `updateSession` called with `{ customer_quote_contentful_id: "cq789" }`
  - Assert: `sendProgressUpdate` called with message containing industry, segment, and country

- [ ] Test: **no industry + segment match, broadens to industry only**
  - Setup: no quotes match `segment`; some match `industry` alone
  - Assert: Claude is called with the broader industry-only set
  - Assert: `updateSession` called with the result's `contentful_id`

- [ ] Test: **no match at all**
  - `getQuotes` returns quotes for completely different industries
  - Assert: throws `Error` with message containing `"No customer quotes found"`

- [ ] Test: **Claude returns invalid JSON**
  - Assert: throws `Error` with message containing `"Failed to parse Claude response"`

Run tests to confirm they fail:

```bash
cd packages/lambdas/pipeline/asset-resolution/customer-quote
npx jest
# Expected: all tests FAIL
```

### 6b. Implement quote-selector.ts

**Files:** `packages/lambdas/pipeline/asset-resolution/customer-quote/src/quote-selector.ts`

- [ ] Implement `selectCustomerQuote(event: AssetResolutionEvent): Promise<{ contentful_id: string }>`:

```typescript
import Anthropic from '@anthropic-ai/sdk';
import { getQuotes } from '../../../../shared/src/airtable-client';
import { getSession, updateSession } from '../../../../shared/src/dynamodb-client';
import { sendProgressUpdate } from '../../../../shared/src/slack-client';
import { getSecret } from '../../../../shared/src/secrets';
import { AssetResolutionEvent, CompanyReport, CustomerQuote } from '../../../../shared/src/types';

export async function selectCustomerQuote(
  event: AssetResolutionEvent
): Promise<{ contentful_id: string }> {
  const { job_id, slack_user_id, slack_channel_id } = event;

  const session = await getSession(slack_user_id, job_id);
  if (!session) throw new Error(`Session not found: USER#${slack_user_id} SESSION#${job_id}`);

  const report: CompanyReport = session.company_report;
  const allQuotes = await getQuotes(); // already filtered by non-empty contentful_id

  // Filter: industry + segment (exact match)
  let candidates = allQuotes.filter(
    (q) =>
      q.industry.toLowerCase() === report.industry.toLowerCase() &&
      q.segment.toLowerCase() === report.segment.toLowerCase()
  );

  // Broaden to industry only if no results
  if (candidates.length === 0) {
    candidates = allQuotes.filter(
      (q) => q.industry.toLowerCase() === report.industry.toLowerCase()
    );
  }

  if (candidates.length === 0) {
    throw new Error(
      `No customer quotes found for industry "${report.industry}" / segment "${report.segment}"`
    );
  }

  const { api_key } = await getSecret('microsite/anthropic');
  const anthropic = new Anthropic({ apiKey: api_key });

  const candidatesText = candidates
    .map(
      (q, i) =>
        `[${i + 1}] contentful_id: ${q.contentful_id}\n` +
        `Company: ${q.company} | Industry: ${q.industry} | Segment: ${q.segment} | Country: ${q.country}\n` +
        `Quote: "${q.quote_text}"`
    )
    .join('\n\n');

  const prompt = `You are selecting the most relevant customer quote for a sales microsite.

Company Profile:
- Account: ${report.account_name}
- Industry: ${report.industry}
- Segment: ${report.segment}
- Country: ${report.country}

Candidate quotes:
${candidatesText}

Select the single most relevant quote. Respond with ONLY valid JSON:
{
  "selected_contentful_id": "<contentful_id of chosen quote>",
  "rationale": "<one sentence explanation>"
}`;

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 256,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = (response.content[0] as { type: 'text'; text: string }).text.trim();

  let parsed: { selected_contentful_id: string; rationale: string };
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Failed to parse Claude response for customer quote selection: ${text}`);
  }

  await updateSession(slack_user_id, job_id, {
    customer_quote_contentful_id: parsed.selected_contentful_id,
  });

  await sendProgressUpdate(
    slack_channel_id,
    '✅',
    `Customer quote selected (${report.industry} / ${report.segment} / ${report.country})`
  );

  return { contentful_id: parsed.selected_contentful_id };
}
```

### 6c. Implement index.ts

**Files:** `packages/lambdas/pipeline/asset-resolution/customer-quote/src/index.ts`

- [ ] Implement Lambda handler:

```typescript
import { selectCustomerQuote } from './quote-selector';
import { AssetResolutionEvent } from '../../../../shared/src/types';

export const handler = async (event: AssetResolutionEvent) => {
  return selectCustomerQuote(event);
};
```

### 6d. Pass customer quote tests

- [ ] Run tests and confirm all pass:

```bash
cd packages/lambdas/pipeline/asset-resolution/customer-quote
npx jest
# Expected: all tests PASS, 0 failures
```

---

## Task 7 — Case Study Selection

### 7a. Write failing tests

**Files:** `packages/lambdas/pipeline/asset-resolution/case-studies/tests/case-study-selector.test.ts`

- [ ] Mock: `airtable-client` (`getCaseStudies`), `dynamodb-client` (`getSession`, `updateSession`), `slack-client` (`sendProgressUpdate`), `@anthropic-ai/sdk`, `node-fetch` or `axios` (for SamsaraGPT)

- [ ] Test: **SamsaraGPT returns 3 valid matches in Airtable**
  - Setup: SamsaraGPT response mentions company names; `getCaseStudies` returns records including those companies with all 3 contentful IDs populated
  - Assert: `updateSession` called with `case_studies` array of length 3
  - Assert: all 3 entries have non-empty `contentful_id_image`, `contentful_id_logo`, `contentful_id_logo_hover`
  - Assert: `sendProgressUpdate` called with `"✅ 3 case studies selected"`

- [ ] Test: **SamsaraGPT returns 2 valid matches, Claude fills 3rd slot**
  - Setup: SamsaraGPT response yields 2 valid Airtable matches; Claude API ranks the rest and selects 1 more
  - Assert: `updateSession` called with `case_studies` array of length 3
  - Assert: Claude was called once to fill the gap

- [ ] Test: **SamsaraGPT unavailable (non-2xx), Claude ranks all 52**
  - Setup: SamsaraGPT fetch throws a network error
  - Assert: Claude is called with all eligible case studies
  - Assert: top 3 selected and stored

- [ ] Test: **fewer than 3 case studies with valid contentful IDs exist at all**
  - Setup: `getCaseStudies` returns only 2 records with all 3 contentful IDs populated
  - Assert: throws `Error` with message containing `"Not enough valid case studies"`

Run tests to confirm they fail:

```bash
cd packages/lambdas/pipeline/asset-resolution/case-studies
npx jest
# Expected: all tests FAIL
```

### 7b. Implement case-study-selector.ts

**Files:** `packages/lambdas/pipeline/asset-resolution/case-studies/src/case-study-selector.ts`

- [ ] Implement helper `isValidCaseStudy(cs: CaseStudy): boolean`:

```typescript
function isValidCaseStudy(cs: CaseStudy): boolean {
  return (
    cs.contentful_id_image.trim() !== '' &&
    cs.contentful_id_logo.trim() !== '' &&
    cs.contentful_id_logo_hover.trim() !== ''
  );
}
```

- [ ] Implement `querySamsaraGPT(accountName: string, industry: string): Promise<string[]>` — returns list of company names from SamsaraGPT response, or throws on failure:

```typescript
async function querySamsaraGPT(accountName: string, industry: string): Promise<string[]> {
  const { api_key, base_url } = await getSecret('microsite/samsaragpt');
  const res = await fetch(`${base_url}/api/samsaragpt/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${api_key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      account_name: accountName,
      query: `Which 3 Samsara case studies are most relevant for this account in ${industry}?`,
    }),
  });

  if (!res.ok) throw new Error(`SamsaraGPT responded ${res.status}`);
  const data = (await res.json()) as { response: string };
  // Extract company names: look for lines or phrases matching known case study company names
  // Return raw response text — caller does cross-reference against Airtable records
  return [data.response]; // caller parses for names
}
```

- [ ] Implement `rankWithClaude(report: CompanyReport, candidates: CaseStudy[], needed: number): Promise<CaseStudy[]>` — Claude ranks candidates by relevance, returns top `needed`:

```typescript
async function rankWithClaude(
  report: CompanyReport,
  candidates: CaseStudy[],
  needed: number
): Promise<CaseStudy[]> {
  const { api_key } = await getSecret('microsite/anthropic');
  const anthropic = new Anthropic({ apiKey: api_key });

  const candidatesText = candidates
    .map((cs, i) => `[${i + 1}] company: "${cs.company}" | metric: ${cs.metric_title}: ${cs.metric_value}`)
    .join('\n');

  const prompt = `You are selecting the most relevant Samsara case studies for a sales microsite.

Company Profile:
- Account: ${report.account_name}
- Industry: ${report.industry}
- Segment: ${report.segment}

Select the ${needed} most relevant case studies. Respond with ONLY valid JSON:
{
  "selected_indices": [<1-based indices of chosen case studies>]
}

Candidates:
${candidatesText}`;

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 256,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = (response.content[0] as { type: 'text'; text: string }).text.trim();
  const parsed = JSON.parse(text) as { selected_indices: number[] };

  return parsed.selected_indices.slice(0, needed).map((idx) => candidates[idx - 1]);
}
```

- [ ] Implement main `selectCaseStudies(event: AssetResolutionEvent): Promise<{ case_studies: CaseStudy[] }>`:

```typescript
export async function selectCaseStudies(
  event: AssetResolutionEvent
): Promise<{ case_studies: CaseStudy[] }> {
  const { job_id, slack_user_id, slack_channel_id } = event;

  const session = await getSession(slack_user_id, job_id);
  if (!session) throw new Error(`Session not found: USER#${slack_user_id} SESSION#${job_id}`);

  const report: CompanyReport = session.company_report;
  const allCaseStudies = await getCaseStudies();
  const validCaseStudies = allCaseStudies.filter(isValidCaseStudy);

  if (validCaseStudies.length < 3) {
    throw new Error(
      `Not enough valid case studies: only ${validCaseStudies.length} have all required contentful IDs`
    );
  }

  let selected: CaseStudy[] = [];

  // Try SamsaraGPT first
  try {
    const gptResponse = await querySamsaraGPT(report.account_name, report.industry);
    const responseText = gptResponse.join(' ').toLowerCase();

    // Cross-reference: match company names mentioned in GPT response against Airtable records
    const gptMatches = validCaseStudies.filter((cs) =>
      responseText.includes(cs.company.toLowerCase())
    );

    selected = gptMatches.slice(0, 3);
  } catch (err) {
    console.warn('SamsaraGPT unavailable for case study selection, falling back to Claude:', err);
  }

  // Fill remaining slots with Claude ranking if needed
  if (selected.length < 3) {
    const alreadySelectedIds = new Set(selected.map((cs) => cs.airtable_record_id));
    const remaining = validCaseStudies.filter((cs) => !alreadySelectedIds.has(cs.airtable_record_id));
    const needed = 3 - selected.length;
    const claudeSelected = await rankWithClaude(report, remaining, needed);
    selected = [...selected, ...claudeSelected];
  }

  await updateSession(slack_user_id, job_id, { case_studies: selected });
  await sendProgressUpdate(slack_channel_id, '✅', '3 case studies selected');

  return { case_studies: selected };
}
```

### 7c. Implement index.ts

**Files:** `packages/lambdas/pipeline/asset-resolution/case-studies/src/index.ts`

- [ ] Implement Lambda handler:

```typescript
import { selectCaseStudies } from './case-study-selector';
import { AssetResolutionEvent } from '../../../../shared/src/types';

export const handler = async (event: AssetResolutionEvent) => {
  return selectCaseStudies(event);
};
```

### 7d. Pass case study tests

- [ ] Run tests and confirm all pass:

```bash
cd packages/lambdas/pipeline/asset-resolution/case-studies
npx jest
# Expected: all tests PASS, 0 failures
```

---

## Task 8 — Coordinated Image Selection (sequential, after CopyGeneration)

> This Lambda is placed AFTER the CopyGeneration step in the state machine, NOT inside the AssetResolution Parallel state. The ASL must be updated to insert an `ImageSelection` state between `CopyGeneration` and `JSONAssembly`.

### 8a. Write failing tests

**Files:** `packages/lambdas/pipeline/image-selection/tests/image-selector.test.ts`

- [ ] Mock: `airtable-client` (`getImageBank`), `dynamodb-client` (`getSession`, `updateSession`), `slack-client` (`sendProgressUpdate`), `@anthropic-ai/sdk`, `@aws-sdk/client-dynamodb`

- [ ] Test: **12 images selected with no duplicates**
  - Setup: `getImageBank` returns 15 records with unique `contentful_id` and `airtable_record_id`
  - Session contains `section_copy` for all 12 slots
  - Mock Claude to return a different `contentful_id` for each call (cycling through available images)
  - Assert: `updateSession` called with `section_images` containing exactly 12 unique contentful_ids
  - Assert: all 12 contentful_ids are distinct (no duplicates)
  - Assert: `sendProgressUpdate` called with `"✅ 12 images selected (no duplicates)"`

- [ ] Test: **atomic DynamoDB `image_usage` update called 12 times**
  - Assert: `UpdateItemCommand` (with `ADD usage_count :inc`) is called once per selected image
  - Assert: each call uses PK `IMAGE#<airtable_record_id>` corresponding to the selected image

- [ ] Test: **image bank exhausted mid-selection (exclusion set = all images)**
  - Setup: `getImageBank` returns exactly 11 records (fewer than 12 required slots)
  - Assert: logs a warning and resets exclusion set, then continues selection from full pool
  - Assert: still selects 12 contentful_ids (with some reuse after reset)
  - Assert: `console.warn` called with message containing `"Image bank exhausted"`

- [ ] Test: **Claude returns a contentful_id not in the candidate pool**
  - Mock Claude to return an unknown `contentful_id` on one call
  - Assert: the selector falls back to the first remaining candidate for that slot
  - Assert: does not crash

Run tests to confirm they fail:

```bash
cd packages/lambdas/pipeline/image-selection
npx jest
# Expected: all tests FAIL
```

### 8b. Implement image-selector.ts

**Files:** `packages/lambdas/pipeline/image-selection/src/image-selector.ts`

- [ ] Define the 12 required section slots in order:

```typescript
import {
  DynamoDBClient,
  UpdateItemCommand,
} from '@aws-sdk/client-dynamodb';
import Anthropic from '@anthropic-ai/sdk';
import { getImageBank } from '../../../shared/src/airtable-client';
import { getSession, updateSession } from '../../../shared/src/dynamodb-client';
import { sendProgressUpdate } from '../../../shared/src/slack-client';
import { getSecret } from '../../../shared/src/secrets';
import {
  AssetResolutionEvent,
  ImageBankRecord,
  SectionImages,
} from '../../../shared/src/types';

// 3 groups × 4 slots each = 12 images total, processed sequentially
const SECTION_GROUPS: Array<{ group: keyof SectionImages; label: string }> = [
  { group: 'features',       label: 'Features slide' },
  { group: 'features',       label: 'Features slide' },
  { group: 'features',       label: 'Features slide' },
  { group: 'features',       label: 'Features slide' },
  { group: 'change_mgmt',    label: 'Change Management image' },
  { group: 'change_mgmt',    label: 'Change Management image' },
  { group: 'change_mgmt',    label: 'Change Management image' },
  { group: 'change_mgmt',    label: 'Change Management image' },
  { group: 'ops_efficiency', label: 'Operational Efficiency image' },
  { group: 'ops_efficiency', label: 'Operational Efficiency image' },
  { group: 'ops_efficiency', label: 'Operational Efficiency image' },
  { group: 'ops_efficiency', label: 'Operational Efficiency image' },
];

const dynamoRaw = new DynamoDBClient({});
```

- [ ] Implement `selectImageForSlot(slot: SectionSlot, sectionCopy: string, candidates: ImageBankRecord[], anthropic: Anthropic): Promise<ImageBankRecord>`:

```typescript
async function selectImageForSlot(
  slot: SectionSlot,
  sectionCopy: string,
  candidates: ImageBankRecord[],
  anthropic: Anthropic
): Promise<ImageBankRecord> {
  const candidateDescriptions = candidates
    .map((img) => `contentful_id: ${img.contentful_id}\n${img.in_depth_description}`)
    .join('\n---\n');

  const prompt = `You are selecting the best image for a microsite section.

Section: ${slot}
Section copy:
${sectionCopy}

Available images (${candidates.length} remaining):
${candidateDescriptions}

Choose the single best matching image. Respond with ONLY valid JSON:
{ "contentful_id": "<selected contentful_id>" }`;

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 128,
    messages: [{ role: 'user', content: prompt }],
  });

  const text = (response.content[0] as { type: 'text'; text: string }).text.trim();
  const parsed = JSON.parse(text) as { contentful_id: string };

  const matched = candidates.find((img) => img.contentful_id === parsed.contentful_id);
  if (!matched) {
    // Fallback: Claude hallucinated an ID — use first remaining candidate
    console.warn(
      `Image selection: Claude returned unknown contentful_id "${parsed.contentful_id}" for slot ${slot}. Falling back to first candidate.`
    );
    return candidates[0];
  }

  return matched;
}
```

- [ ] Implement `incrementImageUsage(airtableRecordId: string): Promise<void>`:

```typescript
async function incrementImageUsage(airtableRecordId: string): Promise<void> {
  await dynamoRaw.send(
    new UpdateItemCommand({
      TableName: 'microsite-image-usage',
      Key: { pk: { S: `IMAGE#${airtableRecordId}` } },
      UpdateExpression: 'ADD usage_count :inc',
      ExpressionAttributeValues: { ':inc': { N: '1' } },
    })
  );
}
```

- [ ] Implement main `selectImages(event: AssetResolutionEvent): Promise<{ section_images: SectionImages }>`:

```typescript
export async function selectImages(
  event: AssetResolutionEvent
): Promise<{ section_images: SectionImages }> {
  const { job_id, slack_user_id, slack_channel_id } = event;

  const session = await getSession(slack_user_id, job_id);
  if (!session) throw new Error(`Session not found: USER#${slack_user_id} SESSION#${job_id}`);

  const allImages = await getImageBank(); // ~209 records with non-empty contentful_id
  const { api_key } = await getSecret('microsite/anthropic');
  const anthropic = new Anthropic({ apiKey: api_key });

  // In-memory exclusion set — guarantees no duplicates within this run
  const exclusionSet = new Set<string>(); // contentful_ids already selected
  const result: SectionImages = { features: [], change_mgmt: [], ops_efficiency: [] };

  for (let i = 0; i < SECTION_GROUPS.length; i++) {
    const { group, label } = SECTION_GROUPS[i];

    // Build candidate pool: all images not yet selected
    let candidates = allImages.filter((img) => !exclusionSet.has(img.contentful_id));

    // If pool exhausted (only possible if image bank has <12 valid records): reset and warn
    if (candidates.length === 0) {
      console.warn(
        `Image bank exhausted after ${exclusionSet.size} selections. Resetting exclusion set for slot ${i + 1}.`
      );
      exclusionSet.clear();
      candidates = [...allImages];
    }

    // Get section copy for this group from the session
    const sectionCopy: string = (session as any)[`${group}_copy`] ?? '';

    const selected = await selectImageForSlot(label, sectionCopy, candidates, anthropic);

    result[group].push(selected.contentful_id);
    exclusionSet.add(selected.contentful_id);

    // Atomic usage count increment — safe for concurrent pipeline runs
    await incrementImageUsage(selected.airtable_record_id);
  }

  await updateSession(slack_user_id, job_id, { section_images: result as SectionImages });
  await sendProgressUpdate(slack_channel_id, '✅', '12 images selected (no duplicates)');

  return { section_images: result as SectionImages };
}
```

### 8c. Implement index.ts

**Files:** `packages/lambdas/pipeline/image-selection/src/index.ts`

- [ ] Implement Lambda handler:

```typescript
import { selectImages } from './image-selector';
import { AssetResolutionEvent } from '../../../shared/src/types';

export const handler = async (event: AssetResolutionEvent) => {
  return selectImages(event);
};
```

### 8d. Pass image selector tests

- [ ] Run tests and confirm all pass:

```bash
cd packages/lambdas/pipeline/image-selection
npx jest
# Expected: all tests PASS, 0 failures
```

---

## Task 9 — Install dependencies and build

- [ ] Install all required packages:

```bash
# Shared package additions
cd /path/to/packages/shared
npm install airtable @anthropic-ai/sdk
npm install --save-dev @types/airtable

# Each asset resolution Lambda
for dir in team-resolution hero-image executive-quote customer-quote case-studies; do
  cd /path/to/packages/lambdas/pipeline/asset-resolution/$dir
  npm install --save-dev jest @types/jest ts-jest aws-sdk-client-mock
done

# image-selection Lambda
cd /path/to/packages/lambdas/pipeline/image-selection
npm install @aws-sdk/client-dynamodb @anthropic-ai/sdk
npm install --save-dev jest @types/jest ts-jest aws-sdk-client-mock
```

- [ ] Verify TypeScript compiles without errors across all new packages:

```bash
cd packages/shared && npx tsc --noEmit
cd packages/lambdas/pipeline/asset-resolution/team-resolution && npx tsc --noEmit
cd packages/lambdas/pipeline/asset-resolution/hero-image && npx tsc --noEmit
cd packages/lambdas/pipeline/asset-resolution/executive-quote && npx tsc --noEmit
cd packages/lambdas/pipeline/asset-resolution/customer-quote && npx tsc --noEmit
cd packages/lambdas/pipeline/asset-resolution/case-studies && npx tsc --noEmit
cd packages/lambdas/pipeline/image-selection && npx tsc --noEmit
# Expected: no output (clean build)
```

- [ ] Run all tests:

```bash
for pkg in \
  packages/shared \
  packages/lambdas/pipeline/asset-resolution/team-resolution \
  packages/lambdas/pipeline/asset-resolution/hero-image \
  packages/lambdas/pipeline/asset-resolution/executive-quote \
  packages/lambdas/pipeline/asset-resolution/customer-quote \
  packages/lambdas/pipeline/asset-resolution/case-studies \
  packages/lambdas/pipeline/image-selection; do
  echo "=== Testing $pkg ==="
  cd $pkg && npm test && cd -
done
# Expected: all test suites pass, 0 failures
```

---

## Task 10 — Update Step Functions ASL

- [ ] Update the Step Functions state machine definition in `infra/lib/state-machine.ts` (or the JSON ASL file):

**AssetResolution Parallel state** — replace stubs with real Lambda ARNs for 5 parallel branches (team-resolution, hero-image, executive-quote, customer-quote, case-studies). Team resolution branch uses `waitForTaskToken`:

```json
{
  "Type": "Task",
  "Resource": "arn:aws:states:::lambda:invoke.waitForTaskToken",
  "Parameters": {
    "FunctionName": "${TeamResolutionFunctionArn}",
    "Payload": {
      "job_id.$": "$.job_id",
      "slack_user_id.$": "$.slack_user_id",
      "slack_channel_id.$": "$.slack_channel_id",
      "taskToken.$": "$$.Task.Token"
    }
  },
  "HeartbeatSeconds": 600,
  "Catch": [
    {
      "ErrorEquals": ["States.HeartbeatTimeout"],
      "Next": "AssetResolutionTimeout"
    }
  ]
}
```

**ImageSelection state** — add as a sequential step after CopyGeneration, before JSONAssembly:

```json
{
  "ImageSelection": {
    "Type": "Task",
    "Resource": "arn:aws:states:::lambda:invoke",
    "Parameters": {
      "FunctionName": "${ImageSelectionFunctionArn}",
      "Payload.$": "$"
    },
    "ResultPath": "$.image_selection_result",
    "Next": "JSONAssembly"
  }
}
```

- [ ] Verify `AssetResolutionTimeout` error handler state exists and sends a Slack DM + marks session failed.

---

## Task 11 — Deploy all Lambdas via CDK

- [ ] Add all 6 new Lambda functions to the CDK stack (`infra/lib/microsite-stack.ts`):

```typescript
// Pattern for each Lambda — repeat for all 6
const teamResolutionFn = new lambda.Function(this, 'TeamResolutionFunction', {
  functionName: 'microsite-team-resolution',
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromAsset(
    path.join(__dirname, '../../packages/lambdas/pipeline/asset-resolution/team-resolution'),
    { bundling: { ... } }
  ),
  timeout: Duration.minutes(14),
  environment: {
    SESSIONS_TABLE: sessionsTable.tableName,
    IMAGE_USAGE_TABLE: imageUsageTable.tableName,
  },
});
```

- [ ] Grant each Lambda the minimum required IAM permissions:
  - All asset resolution Lambdas: `dynamodb:GetItem`, `dynamodb:UpdateItem` on `microsite-sessions`
  - Image selection Lambda: additionally `dynamodb:UpdateItem` on `microsite-image-usage`
  - Team resolution Lambda: additionally `states:SendTaskSuccess` (to resume SFN from Lambda A)
  - All: `secretsmanager:GetSecretValue` on `microsite/*`

- [ ] Deploy:

```bash
cd infra
npx cdk deploy MicrositeAgentStack
# Expected:
# MicrositeAgentStack: deploying...
# MicrositeAgentStack: deployment complete ✅
```

- [ ] Verify all 6 Lambdas are deployed:

```bash
for fn in microsite-team-resolution microsite-hero-image microsite-executive-quote \
           microsite-customer-quote microsite-case-studies microsite-image-selection; do
  aws lambda get-function --function-name $fn --query 'Configuration.LastModified'
done
# Expected: 6 recent timestamps (within last 5 minutes)
```

---

## Task 12 — End-to-end test

- [ ] Trigger a full pipeline run via Slack DM:

```
User: new site
Bot:  Ready to build your microsite. What's the account name?
User: CHS Transportation and Logistics
# ... complete input collection through Phase 5 ...
```

- [ ] Confirm Step Functions execution reaches and passes AssetResolution Parallel state:

```bash
aws stepfunctions describe-execution \
  --execution-arn <execution-arn> \
  --query 'status'
# Expected: "RUNNING" (waiting for CopyGeneration / ImageSelection) or "SUCCEEDED"
```

- [ ] Verify all 5 parallel asset fields are stored in DynamoDB after AssetResolution completes:

```bash
aws dynamodb get-item \
  --table-name microsite-sessions \
  --key '{"pk":{"S":"USER#<your-slack-id>"},"sk":{"S":"SESSION#<job-id>"}}' \
  --query 'Item.{hero:hero_image_contentful_id,exec_quote:exec_quote_text,customer_quote:customer_quote_contentful_id,case_studies:case_studies,team:team}'
# Expected: all 5 fields non-null
```

- [ ] After CopyGeneration (Phase 7 stub or real): verify `section_images` stored in DynamoDB:

```bash
aws dynamodb get-item \
  --table-name microsite-sessions \
  --key '{"pk":{"S":"USER#<your-slack-id>"},"sk":{"S":"SESSION#<job-id>"}}' \
  --query 'Item.section_images'
# Expected: object with keys { features: [...4 ids], change_mgmt: [...4 ids], ops_efficiency: [...4 ids] }, all strings non-empty
```

- [ ] Verify no duplicate `contentful_id` values in `section_images`:

```bash
# Run this check manually in a Node REPL or script:
# const { features, change_mgmt, ops_efficiency } = session.section_images;
# const imgs = [...features, ...change_mgmt, ...ops_efficiency];
# assert(imgs.length === 12, 'Expected 12 images');
# assert(new Set(imgs).size === imgs.length, 'Duplicate images found!');
# Expected: no assertion error
```

- [ ] Verify `microsite-image-usage` table incremented correctly (12 rows updated):

```bash
aws dynamodb scan --table-name microsite-image-usage --select COUNT
# Expected: count increases by 12 compared to pre-run scan
```

- [ ] If exec sponsor was not in SamsaraGPT data: confirm bot DMs user asking for exec sponsor, and that replying with a name + title resumes the Step Functions execution.

---

## Task 13 — Commit

- [ ] Stage and commit all new files:

```bash
git add \
  packages/shared/src/types.ts \
  packages/shared/src/airtable-client.ts \
  packages/lambdas/pipeline/asset-resolution/ \
  packages/lambdas/pipeline/image-selection/ \
  infra/lib/microsite-stack.ts \
  infra/lib/state-machine.ts

git commit -m "feat(phase-6): implement all 6 asset resolution Lambdas with coordinated image selection

- Team resolution with waitForTaskToken fallback for missing exec sponsor
- Hero image deterministic lookup with language fallback
- Executive quote selection via Claude (text-only, no contentful_id)
- Customer quote selection with industry/segment filter + Claude ranking
- Case study selection via SamsaraGPT + Claude fallback
- Image selection moved to sequential step post-CopyGeneration; single-pass
  in-memory exclusion set guarantees no duplicate images within a run;
  atomic DynamoDB ADD increments usage_count safely across concurrent runs"
```

---

## Definition of Done

Phase 6 is complete when all of the following are true:

- [ ] All unit tests pass across all 6 Lambda packages (0 failures)
- [ ] TypeScript compiles cleanly with no errors in all packages
- [ ] CDK deploy succeeds with no drift
- [ ] All 6 Lambda functions visible in AWS Console with recent `LastModified` timestamps
- [ ] End-to-end pipeline run stores all 5 parallel asset fields in DynamoDB: `hero_image_contentful_id`, `exec_quote_text`, `customer_quote_contentful_id`, `case_studies` (array of 3), `team`
- [ ] `section_images` stored in DynamoDB with exactly 12 keys, all unique contentful_ids
- [ ] `microsite-image-usage` table receives 12 atomic increments per pipeline run
- [ ] waitForTaskToken path exercised: bot asks for exec sponsor when not found; user reply resumes execution
- [ ] No secrets in source code — all credentials via Secrets Manager

---

## Key design decisions

| Decision | Rationale |
|---|---|
| Image selection placed AFTER CopyGeneration (sequential) | Section copy is the primary relevance signal for image matching. Running in parallel with copy generation would require selecting images blind, defeating Claude's relevance scoring. |
| In-memory exclusion set (not DynamoDB lock) for image uniqueness | Within a single run, uniqueness is guaranteed without distributed coordination overhead. Cross-run reuse is intentional — `usage_count` is a soft signal, not a hard constraint. |
| Atomic DynamoDB `ADD` for `usage_count` | Airtable has no atomic increment — concurrent writes corrupt last-write-wins. DynamoDB `ADD` is safe under concurrent pipeline runs. |
| `waitForTaskToken` with `HeartbeatSeconds: 600` | Prevents indefinite waits. If the user doesn't reply in 10 minutes, Step Functions transitions to an error handler that notifies the user and marks the session failed. |
| Executive quotes stored as text, not contentful_id | Exec quotes are injected as raw copy into the JSON payload — they are not referenced as Contentful media assets. No content upload needed. |
| SamsaraGPT-first with Claude fallback for case studies | SamsaraGPT has Salesforce account context that Claude lacks. Claude covers the SamsaraGPT-unavailable path and fills gaps when GPT returns fewer than 3 valid Airtable matches. |
| Hero image language fallback to `en-US` | Airtable may not have hero images for every language. English is the universal fallback since all hero images exist for `en-US`. |
| Claude model: `claude-opus-4-5` | Used for all AI-driven selection tasks in this phase. Can be downgraded to a faster/cheaper model if latency or cost becomes a concern. |
