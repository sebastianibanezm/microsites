# CTA Selection + Case Study Image IDs + Payload Format Fixes — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add CTA selection step to the pipeline and fix five payload format mismatches so the Build API receives the correct JSON structure.

**Architecture:** New `cta-selection.ts` step runs in Step 3 parallel, fetches ~18 CTAs from Airtable, uses Claude to pick the best fit, adds `cta_text`/`cta_url` to `JobContext`. Payload assembler receives both CTA values and case study contentful IDs through `sessionLike`, then emits them in the correct positions. Section manifest drops Personas (8 sections); Case Studies moves from order 5 to order 9 in the output.

**Tech Stack:** TypeScript, Express, Jest + ts-jest, Airtable SDK, Anthropic SDK (`claude-sonnet-4-6`).

---

## File Map

| File | Action | What changes |
|---|---|---|
| `vibes/microsite-pipeline/src/server/pipeline/steps/cta-selection.ts` | **Create** | New step: Airtable fetch → Claude select → return `{ cta_text, cta_url }` |
| `vibes/microsite-pipeline/src/server/__tests__/cta-selection.test.ts` | **Create** | Unit tests for the CTA step |
| `vibes/microsite-pipeline/src/server/pipeline/runner.ts` | **Modify** | Add `cta_text?/cta_url?` to `JobContext`; import + call `runCtaSelection` in Step 3 |
| `vibes/microsite-pipeline/src/server/__tests__/runner.test.ts` | **Modify** | Mock `runCtaSelection`; assert it's called and values merge into ctx |
| `vibes/microsite-pipeline/src/server/pipeline/steps/build-trigger.ts` | **Modify** | Add `cta_text`, `cta_url` to `sessionLike` |
| `packages/lambdas/pipeline/copy-generation/src/section-generator.ts` | **Modify** | Remove Personas from `SECTION_MANIFEST` (8 sections) |
| `packages/lambdas/pipeline/build-trigger/src/payload-assembler.ts` | **Modify** | Fix Hero CTA, Customer Quote `media`, Innovation content, Case Studies order+image_ids, remove Personas, length 9→8 |
| `packages/lambdas/pipeline/build-trigger/tests/payload-assembler.test.ts` | **Modify** | Rewrite tests to match new assembler behavior |

---

## Task 1: `cta-selection.ts` — new step + unit tests

**Files:**
- Create: `vibes/microsite-pipeline/src/server/pipeline/steps/cta-selection.ts`
- Create: `vibes/microsite-pipeline/src/server/__tests__/cta-selection.test.ts`

### Context

The step follows the same pattern as every other step in `steps/`: accepts `ctx: JobContext`, returns `Promise<Partial<JobContext>>`. Airtable calls use `process.env.AIRTABLE_API_KEY` and `process.env.AIRTABLE_BASE_ID` directly (same pattern as `airtable-jobs.ts` in the same vibe — NOT the shared `airtable-client.ts` which uses `getSecret`). Anthropic calls use `new Anthropic()` and `claude-sonnet-4-6` (same pattern as `case-studies.ts`).

CTA table: `tblOO4uMsKOxhbLvS`. Airtable field names are `Name` (display text) and `URL` (destination). Records with blank Name or URL after trimming are filtered before the Claude call.

Claude JSON extraction: use `raw.match(/\{[\s\S]*\}/)` to extract the first JSON object — handles both plain JSON and markdown-fenced responses.

- [ ] **Step 1: Write the failing tests**

Create `vibes/microsite-pipeline/src/server/__tests__/cta-selection.test.ts`:

```typescript
import { runCtaSelection } from '../pipeline/steps/cta-selection';
import type { JobContext } from '../pipeline/runner';

// Mock Airtable — firstPage returns records
const mockFirstPage = jest.fn();
const mockSelect = jest.fn(() => ({ firstPage: mockFirstPage }));
const mockTableFn = jest.fn(() => ({ select: mockSelect }));

jest.mock('airtable', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    base: () => mockTableFn,
  })),
}));

// Mock Anthropic
const mockMessagesCreate = jest.fn();
jest.mock('@anthropic-ai/sdk', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({
    messages: { create: mockMessagesCreate },
  })),
}));

const BASE_CTX: JobContext = {
  job_id: 'j1',
  account_name: 'Acme Corp',
  exec_sponsor: 'Jane',
  pdf_path: '/tmp/j1/account-plan.pdf',
  logo_path: '/tmp/j1/logo.png',
  company_report: { company_summary: 'Acme is a trucking company in the US.' } as any,
};

const MOCK_CTA_RECORDS = [
  { fields: { Name: 'Get a Demo', URL: 'https://www.samsara.com/demo' } },
  { fields: { Name: 'Explore Solutions', URL: 'https://www.samsara.com/solutions' } },
  { fields: { Name: 'Contact Sales', URL: 'https://www.samsara.com/contact' } },
];

beforeEach(() => jest.clearAllMocks());

it('returns cta_text and cta_url when Claude returns plain JSON', async () => {
  mockFirstPage.mockResolvedValueOnce(MOCK_CTA_RECORDS);
  mockMessagesCreate.mockResolvedValueOnce({
    content: [{ text: '{"cta_text": "Get a Demo", "cta_url": "https://www.samsara.com/demo"}' }],
  });
  const result = await runCtaSelection(BASE_CTX);
  expect(result.cta_text).toBe('Get a Demo');
  expect(result.cta_url).toBe('https://www.samsara.com/demo');
});

it('parses Claude response wrapped in markdown fences', async () => {
  mockFirstPage.mockResolvedValueOnce(MOCK_CTA_RECORDS);
  mockMessagesCreate.mockResolvedValueOnce({
    content: [{ text: '```json\n{"cta_text": "Explore Solutions", "cta_url": "https://www.samsara.com/solutions"}\n```' }],
  });
  const result = await runCtaSelection(BASE_CTX);
  expect(result.cta_text).toBe('Explore Solutions');
  expect(result.cta_url).toBe('https://www.samsara.com/solutions');
});

it('throws when Claude response contains no JSON object', async () => {
  mockFirstPage.mockResolvedValueOnce(MOCK_CTA_RECORDS);
  mockMessagesCreate.mockResolvedValueOnce({
    content: [{ text: 'I cannot determine the best CTA for this account.' }],
  });
  await expect(runCtaSelection(BASE_CTX)).rejects.toThrow('failed to parse CTA response');
});

it('filters out records with blank Name and passes only valid CTAs to Claude', async () => {
  mockFirstPage.mockResolvedValueOnce([
    { fields: { Name: '', URL: 'https://www.samsara.com/solutions' } },      // blank Name — filtered
    { fields: { Name: 'Explore Solutions', URL: 'https://www.samsara.com/solutions' } }, // valid
  ]);
  mockMessagesCreate.mockResolvedValueOnce({
    content: [{ text: '{"cta_text": "Explore Solutions", "cta_url": "https://www.samsara.com/solutions"}' }],
  });
  await runCtaSelection(BASE_CTX);
  const promptContent = mockMessagesCreate.mock.calls[0][0].messages[0].content as string;
  // Blank-Name record is filtered; only the valid CTA appears in the prompt
  const ctaLines = promptContent.split('\n').filter((l: string) => l.includes(' | '));
  expect(ctaLines).toHaveLength(1);
  expect(ctaLines[0]).toContain('Explore Solutions');
});

it('throws when all CTA records have blank fields', async () => {
  mockFirstPage.mockResolvedValueOnce([
    { fields: { Name: '', URL: '' } },
    { fields: { Name: '   ', URL: 'https://www.samsara.com/contact' } },
  ]);
  await expect(runCtaSelection(BASE_CTX)).rejects.toThrow(
    'no valid CTAs found after filtering blank fields'
  );
});
```

- [ ] **Step 2: Run tests — confirm they all fail**

```bash
cd vibes/microsite-pipeline && npx jest __tests__/cta-selection.test.ts --no-coverage 2>&1 | tail -20
```

Expected: FAIL — `Cannot find module '../pipeline/steps/cta-selection'`

- [ ] **Step 3: Implement `cta-selection.ts`**

Create `vibes/microsite-pipeline/src/server/pipeline/steps/cta-selection.ts`:

```typescript
import Airtable from 'airtable';
import Anthropic from '@anthropic-ai/sdk';
import type { JobContext } from '../runner';
import { CompanyReport } from '@samsara-microsite/shared';

const CTA_TABLE_ID = 'tblOO4uMsKOxhbLvS';

interface CtaRecord {
  Name: string;
  URL: string;
}

async function fetchCtas(): Promise<CtaRecord[]> {
  const base = new Airtable({ apiKey: process.env.AIRTABLE_API_KEY }).base(
    process.env.AIRTABLE_BASE_ID!
  );
  const records = await base(CTA_TABLE_ID).select().firstPage();
  return records
    .filter((r) => {
      const name = String(r.fields['Name'] ?? '').trim();
      const url = String(r.fields['URL'] ?? '').trim();
      return name !== '' && url !== '';
    })
    .map((r) => ({
      Name: String(r.fields['Name']).trim(),
      URL: String(r.fields['URL']).trim(),
    }));
}

export async function runCtaSelection(ctx: JobContext): Promise<Partial<JobContext>> {
  const ctas = await fetchCtas();
  if (ctas.length === 0) {
    throw new Error('no valid CTAs found after filtering blank fields');
  }

  const report = ctx.company_report as CompanyReport;
  const ctaList = ctas.map((c) => `${c.Name} | ${c.URL}`).join('\n');
  const prompt = `You are selecting a Call to Action for a microsite targeting ${ctx.account_name}.

Company summary:
${report.company_summary}

Available CTAs (Name | URL):
${ctaList}

Select the single most appropriate CTA for this account. Respond with valid JSON only:
{"cta_text": "...", "cta_url": "..."}`;

  const anthropic = new Anthropic();
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 64,
    messages: [{ role: 'user', content: prompt }],
  });

  const raw = (response.content[0] as { text: string }).text;
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) throw new Error('failed to parse CTA response: no JSON object found');
  const { cta_text, cta_url } = JSON.parse(match[0]);
  if (!cta_text || !cta_url) {
    throw new Error('failed to parse CTA response: missing cta_text or cta_url');
  }

  return { cta_text, cta_url };
}
```

- [ ] **Step 4: Run tests — confirm all 5 pass**

```bash
cd vibes/microsite-pipeline && npx jest __tests__/cta-selection.test.ts --no-coverage 2>&1 | tail -10
```

Expected: PASS — 5 tests, 0 failures.

- [ ] **Step 5: Commit**

```bash
git add vibes/microsite-pipeline/src/server/pipeline/steps/cta-selection.ts \
        vibes/microsite-pipeline/src/server/__tests__/cta-selection.test.ts
git commit -m "feat(pipeline): add CTA selection step with Airtable + Claude"
```

---

## Task 2: `runner.ts` — add CTA to JobContext + Step 3 parallel + update runner tests

**Files:**
- Modify: `vibes/microsite-pipeline/src/server/pipeline/runner.ts`
- Modify: `vibes/microsite-pipeline/src/server/__tests__/runner.test.ts`

### Context

`JobContext` is defined directly in `runner.ts` (not in a shared package). Add `cta_text?: string` and `cta_url?: string` to the interface. Add the import for `runCtaSelection` and add it to the Step 3 `Promise.all` array alongside `runHeroImage`, `runExecQuote`, etc.

The runner test mocks every step module at the top. Add a mock for `cta-selection` following the exact same pattern as the other step mocks.

- [ ] **Step 1: Write the failing tests**

Add these tests to `vibes/microsite-pipeline/src/server/__tests__/runner.test.ts`. Add the mock at the top with the other step mocks, then add the two test cases at the bottom:

Add to the jest.mock block at top of runner.test.ts (after the existing mocks):
```typescript
jest.mock('../pipeline/steps/cta-selection', () => ({ runCtaSelection: jest.fn().mockResolvedValue({ cta_text: 'Get a Demo', cta_url: 'https://www.samsara.com/demo' }) }));
```

Add these two tests at the bottom of the file:
```typescript
it('calls runCtaSelection in Step 3 parallel group', async () => {
  await runPipeline({ ...BASE_CONTEXT });
  const { runCtaSelection } = require('../pipeline/steps/cta-selection');
  expect(runCtaSelection).toHaveBeenCalled();
});

it('merges cta_text and cta_url into JobContext so build-trigger receives them', async () => {
  const { runBuildTrigger } = require('../pipeline/steps/build-trigger');
  let capturedCtx: any;
  runBuildTrigger.mockImplementationOnce(async (ctx: any) => {
    capturedCtx = { ...ctx };
    return { staging_url: 'https://staging.example.com/acme' };
  });
  await runPipeline({ ...BASE_CONTEXT });
  expect(capturedCtx.cta_text).toBe('Get a Demo');
  expect(capturedCtx.cta_url).toBe('https://www.samsara.com/demo');
});
```

- [ ] **Step 2: Run runner tests — confirm new tests fail**

```bash
cd vibes/microsite-pipeline && npx jest __tests__/runner.test.ts --no-coverage 2>&1 | tail -20
```

Expected: FAIL — `runCtaSelection` not a function (module doesn't exist in runner yet), or "Cannot find module".

- [ ] **Step 3: Update `runner.ts`**

In `vibes/microsite-pipeline/src/server/pipeline/runner.ts`, make three changes:

**A) Add `cta_text` and `cta_url` to the `JobContext` interface** (after `logo_asset_id`):
```typescript
  cta_text?: string;
  cta_url?: string;
```

**B) Add import at the top** (after the `runLogoCompositing` import):
```typescript
import { runCtaSelection } from './steps/cta-selection';
```

**C) Add `runCtaSelection` to the Step 3 `Promise.all`** — find the block that currently reads:
```typescript
const assetResults = await Promise.all([
  step(ctx, 'hero_image', () => runHeroImage(ctx)),
  step(ctx, 'exec_quote', () => runExecQuote(ctx)),
  step(ctx, 'customer_quote', () => runCustomerQuote(ctx)),
  step(ctx, 'case_studies', () => runCaseStudies(ctx)),
  step(ctx, 'logo_compositing', () => runLogoCompositing(ctx)),
]);
```

Replace with:
```typescript
const assetResults = await Promise.all([
  step(ctx, 'hero_image', () => runHeroImage(ctx)),
  step(ctx, 'exec_quote', () => runExecQuote(ctx)),
  step(ctx, 'customer_quote', () => runCustomerQuote(ctx)),
  step(ctx, 'case_studies', () => runCaseStudies(ctx)),
  step(ctx, 'logo_compositing', () => runLogoCompositing(ctx)),
  step(ctx, 'cta_selection', () => runCtaSelection(ctx)),
]);
```

- [ ] **Step 4: Run all vibe tests — confirm all pass**

```bash
cd vibes/microsite-pipeline && npx jest --no-coverage 2>&1 | tail -15
```

Expected: PASS — all tests including the 2 new runner tests.

- [ ] **Step 5: Commit**

```bash
git add vibes/microsite-pipeline/src/server/pipeline/runner.ts \
        vibes/microsite-pipeline/src/server/__tests__/runner.test.ts
git commit -m "feat(pipeline): wire CTA selection into Step 3 parallel group"
```

---

## Task 3: `build-trigger.ts` — pass CTA fields to assembler

**Files:**
- Modify: `vibes/microsite-pipeline/src/server/pipeline/steps/build-trigger.ts`
- Create: `vibes/microsite-pipeline/src/server/__tests__/build-trigger.test.ts`

### Context

The `sessionLike` object in `build-trigger.ts` is an inline object literal passed to `assemblePayload`. The test verifies that `assemblePayload` receives `cta_text` and `cta_url` by mocking `assemblePayload` and `runBuildWithPolling` and capturing the argument. Both modules are dynamic-imported inside the function, so mock them using `jest.mock` with their exact paths relative to the test file root.

- [ ] **Step 1: Write the failing test**

Create `vibes/microsite-pipeline/src/server/__tests__/build-trigger.test.ts`:

```typescript
import { runBuildTrigger } from '../pipeline/steps/build-trigger';
import type { JobContext } from '../pipeline/runner';

const mockAssemblePayload = jest.fn().mockReturnValue({ data: [] });
const mockRunBuildWithPolling = jest.fn().mockResolvedValue({ staging_url: 'https://staging.example.com' });

// Dynamic imports inside runBuildTrigger require jest.mock on the resolved paths
jest.mock(
  '../../../../../packages/lambdas/pipeline/build-trigger/src/payload-assembler',
  () => ({ assemblePayload: mockAssemblePayload }),
  { virtual: true }
);
jest.mock(
  '../../../../../packages/lambdas/pipeline/build-trigger/src/build-api-client',
  () => ({ runBuildWithPolling: mockRunBuildWithPolling }),
  { virtual: true }
);

const BASE_CTX: JobContext = {
  job_id: 'j1',
  account_name: 'Acme',
  exec_sponsor: 'Jane',
  pdf_path: '/tmp/j1/account-plan.pdf',
  logo_path: '/tmp/j1/logo.png',
  cta_text: 'Get a Demo',
  cta_url: 'https://www.samsara.com/demo',
};

beforeEach(() => jest.clearAllMocks());

it('passes cta_text and cta_url to assemblePayload in sessionLike', async () => {
  await runBuildTrigger(BASE_CTX);
  expect(mockAssemblePayload).toHaveBeenCalledWith(
    expect.objectContaining({ cta_text: 'Get a Demo', cta_url: 'https://www.samsara.com/demo' })
  );
});
```

- [ ] **Step 2: Run test — confirm it fails**

```bash
cd vibes/microsite-pipeline && npx jest __tests__/build-trigger.test.ts --no-coverage 2>&1 | tail -15
```

Expected: FAIL — `assemblePayload` called without `cta_text`/`cta_url`.

- [ ] **Step 3: Update `build-trigger.ts`**

In `vibes/microsite-pipeline/src/server/pipeline/steps/build-trigger.ts`, find the `sessionLike` object and add `cta_text` and `cta_url`:

```typescript
const sessionLike = {
  account_name: ctx.account_name,
  generated_sections: ctx.generated_sections,
  section_images: ctx.section_images,
  logo_asset_id: ctx.logo_asset_id,
  hero_image_contentful_id: ctx.hero_image_contentful_id,
  exec_quote_contentful_id: (ctx.exec_quote as { contentful_id?: string } | undefined)?.contentful_id,
  exec_quote_text: (ctx.exec_quote as { text?: string } | undefined)?.text,
  customer_quote_contentful_id: ctx.customer_quote_contentful_id,
  case_studies: ctx.case_studies,
  company_report: ctx.company_report,
  cta_text: ctx.cta_text,
  cta_url: ctx.cta_url,
};
```

- [ ] **Step 4: Run all vibe tests — confirm all pass**

```bash
cd vibes/microsite-pipeline && npx jest --no-coverage 2>&1 | tail -10
```

Expected: PASS — including the new build-trigger test.

- [ ] **Step 5: Commit**

```bash
git add vibes/microsite-pipeline/src/server/pipeline/steps/build-trigger.ts \
        vibes/microsite-pipeline/src/server/__tests__/build-trigger.test.ts
git commit -m "feat(pipeline): pass cta_text/cta_url through to payload assembler"
```

---

## Task 4: `section-generator.ts` + `payload-assembler.ts` + tests — remove Personas + all format fixes

> These two source changes are combined into one task. The assembler tests must go green in the same commit as the Personas removal — never commit with tests intentionally broken.

**Files:**
- Modify: `packages/lambdas/pipeline/copy-generation/src/section-generator.ts`
- Modify: `packages/lambdas/pipeline/build-trigger/src/payload-assembler.ts`
- Modify: `packages/lambdas/pipeline/build-trigger/tests/payload-assembler.test.ts`

### Context

The assembler currently checks for 9 sections; after removing Personas it expects 8. Both changes must land together. The SECTION_MANIFEST in `section-generator.ts` currently has 9 entries ending with `{ order: 9, name: 'Personas', ... }` — remove that entry. The assembler has five format bugs detailed below. Tests are rewritten before the implementation so they fail first.

**Assembler index → output order mapping (after fix):**
- `[0]` → order 1 Hero (+ CTA merge + image_ids)
- `[1]` → order 2 Customer Quote (image_ids uses `media`)
- `[2]` → order 3 The Team (verbatim)
- `[3]` → order 4 Features (image_ids 4× media)
- (order 5 skipped)
- `[5]` → order 6 Change Management (image_ids 4× media)
- `[6]` → order 7 Operational Efficiency (image_ids 4× media)
- `[7]` → order 8 Innovation (`content: { website_copy: {} }`)
- `[4]` → order 9 Case Studies (emitted last, image_ids image/logo/logoHover)

**Output `data[]` positions (0-indexed):**
`data[0]`=Hero · `data[1]`=Customer Quote · `data[2]`=The Team · `data[3]`=Features · `data[4]`=Change Mgmt · `data[5]`=Op Efficiency · `data[6]`=Innovation · `data[7]`=Case Studies

- [ ] **Step 1: Write the new test file**

Completely replace `packages/lambdas/pipeline/build-trigger/tests/payload-assembler.test.ts` with:

```typescript
import { assemblePayload } from '../src/payload-assembler';

const mockSession = {
  account_name: 'CHS Transportation and Logistics',
  slack_channel_id: 'D051G3MHCQ3',
  slack_user_id: 'U051G3MHCQ3',
  hero_image_contentful_id: 'hero-cid-001',
  logo_asset_id: 'logo-cid-001',
  exec_quote_text: 'Samsara helps us move faster.',
  customer_quote_contentful_id: 'quote-cid-001',
  cta_text: 'EXPLORE OUR SOLUTIONS',
  cta_url: 'https://www.samsara.com/solutions',
  case_studies: [
    { company: 'Acme Freight', contentful_id_image: 'cs1-img', contentful_id_logo: 'cs1-logo', contentful_id_logo_hover: 'cs1-logo-hover' },
    { company: 'Blue Ridge Logistics', contentful_id_image: 'cs2-img', contentful_id_logo: 'cs2-logo', contentful_id_logo_hover: 'cs2-logo-hover' },
    { company: 'Riverfront Hauling', contentful_id_image: 'cs3-img', contentful_id_logo: 'cs3-logo', contentful_id_logo_hover: 'cs3-logo-hover' },
  ],
  company_report: { language: 'en-US' },
  // 8 sections: Hero[0], CustomerQuote[1], TheTeam[2], Features[3],
  // CaseStudies[4], ChangeMgmt[5], OpsEff[6], Innovation[7]
  generated_sections: [
    { modular_row_id: 'row-hero-001',       content: { website_copy: { Hero_Tagline: 'Move smarter' } } },
    { modular_row_id: 'row-quote-001',      content: { website_copy: { Quote_Text: 'Samsara changed everything.' } } },
    { modular_row_id: 'row-team-001',       content: { website_copy: { Team_Section_Title: 'Your Samsara Team' } } },
    { modular_row_id: 'row-features-001',   content: { website_copy: { Features_Carousel_Title: 'Purpose-built' } } },
    { modular_row_id: 'row-casestudies-001', content: { website_copy: { Case_Study_1_Title: '74%+', Case_Study_1_Text: 'Speeding Cut' } } },
    { modular_row_id: 'row-changemgmt-001', content: { website_copy: { Change_Mgmt_Title: 'Seamless onboarding' } } },
    { modular_row_id: 'row-opseff-001',     content: { website_copy: { Ops_Title: 'Cut costs' } } },
    { modular_row_id: 'row-innovation-001', content: { someField: 'ignored' } },  // assembler hardcodes { website_copy: {} }, never reads this
  ],
  section_images: {
    features: ['feat-img-1', 'feat-img-2', 'feat-img-3', 'feat-img-4'],
    change_mgmt: ['cm-img-1', 'cm-img-2', 'cm-img-3', 'cm-img-4'],
    ops_efficiency: ['oe-img-1', 'oe-img-2', 'oe-img-3', 'oe-img-4'],
  },
};

describe('assemblePayload', () => {
  it('sets correct top-level fields', () => {
    const payload = assemblePayload(mockSession);
    expect(payload.workflow_type).toBe('abm');
    expect(payload.company_name).toBe('CHS Transportation and Logistics');
    expect(payload.locale).toBe('en-US');
    expect(payload.source).toBe('api');
  });

  it('sets correct communication_channel', () => {
    const payload = assemblePayload(mockSession);
    expect(payload.communication_channel).toEqual({
      type: 'slack',
      channel: 'D051G3MHCQ3',
      thread_ts: null,
      user_id: 'U051G3MHCQ3',
    });
  });

  it('produces exactly 8 sections', () => {
    const payload = assemblePayload(mockSession);
    expect(payload.data).toHaveLength(8);
  });

  it('does not emit any section with order 5', () => {
    const payload = assemblePayload(mockSession);
    expect(payload.data.find((s) => s.order === 5)).toBeUndefined();
  });

  it('does not emit any section named Personas', () => {
    const payload = assemblePayload(mockSession);
    expect(payload.data.find((s) => s.name === 'Personas')).toBeUndefined();
  });

  // Hero (order 1, data[0])
  it('Hero has correct order and image_ids', () => {
    const payload = assemblePayload(mockSession);
    const section = payload.data[0];
    expect(section.order).toBe(1);
    expect(section.name).toBe('Hero');
    expect(section.modular_row_id).toBe('row-hero-001');
    const imageIds = section.content.image_ids as Record<string, Record<string, string>>;
    expect(imageIds.position_1).toEqual({ content: 'hero-cid-001' });
    expect(imageIds.position_2).toEqual({ content: 'logo-cid-001' });
  });

  it('Hero website_copy includes CTA_Text and CTA_URL from session', () => {
    const payload = assemblePayload(mockSession);
    const wc = payload.data[0].content.website_copy as Record<string, string>;
    expect(wc.CTA_Text).toBe('EXPLORE OUR SOLUTIONS');
    expect(wc.CTA_URL).toBe('https://www.samsara.com/solutions');
  });

  it('Hero website_copy omits CTA fields when session.cta_text is absent', () => {
    const session = { ...mockSession, cta_text: undefined, cta_url: undefined };
    const payload = assemblePayload(session);
    const wc = payload.data[0].content.website_copy as Record<string, string>;
    expect('CTA_Text' in wc).toBe(false);
    expect('CTA_URL' in wc).toBe(false);
  });

  // Customer Quote (order 2, data[1])
  it('Customer Quote image_ids uses media key (not content)', () => {
    const payload = assemblePayload(mockSession);
    const section = payload.data[1];
    expect(section.order).toBe(2);
    const imageIds = section.content.image_ids as Record<string, Record<string, string>>;
    expect(imageIds.position_1).toEqual({ media: 'quote-cid-001' });
    expect('content' in imageIds.position_1).toBe(false);
  });

  // The Team (order 3, data[2])
  it('The Team passes content verbatim with no image_ids', () => {
    const payload = assemblePayload(mockSession);
    const section = payload.data[2];
    expect(section.order).toBe(3);
    expect(section.content).toEqual(mockSession.generated_sections[2].content);
    expect('image_ids' in section.content).toBe(false);
  });

  // Features (order 4, data[3])
  it('Features has media image_ids for all 4 positions', () => {
    const payload = assemblePayload(mockSession);
    const section = payload.data[3];
    expect(section.order).toBe(4);
    const imageIds = section.content.image_ids as Record<string, Record<string, string>>;
    expect(imageIds.position_1).toEqual({ media: 'feat-img-1' });
    expect(imageIds.position_2).toEqual({ media: 'feat-img-2' });
    expect(imageIds.position_3).toEqual({ media: 'feat-img-3' });
    expect(imageIds.position_4).toEqual({ media: 'feat-img-4' });
  });

  // Change Management (order 6, data[4])
  it('Change Management is at payload order 6 and uses generatedSections[5]', () => {
    const payload = assemblePayload(mockSession);
    const section = payload.data[4];
    expect(section.order).toBe(6);
    expect(section.name).toBe('Change Management');
    expect(section.modular_row_id).toBe('row-changemgmt-001');
    const imageIds = section.content.image_ids as Record<string, Record<string, string>>;
    expect(imageIds.position_1).toEqual({ media: 'cm-img-1' });
    expect(imageIds.position_4).toEqual({ media: 'cm-img-4' });
  });

  // Operational Efficiency (order 7, data[5])
  it('Operational Efficiency is at payload order 7 and uses generatedSections[6]', () => {
    const payload = assemblePayload(mockSession);
    const section = payload.data[5];
    expect(section.order).toBe(7);
    expect(section.name).toBe('Operational Efficiency');
    expect(section.modular_row_id).toBe('row-opseff-001');
    const imageIds = section.content.image_ids as Record<string, Record<string, string>>;
    expect(imageIds.position_1).toEqual({ media: 'oe-img-1' });
    expect(imageIds.position_4).toEqual({ media: 'oe-img-4' });
  });

  // Innovation (order 8, data[6]) — assembler hardcodes content, never passes through generated content
  it('Innovation is at payload order 8 with hardcoded content { website_copy: {} } regardless of generated section', () => {
    // generated_sections[7].content is { someField: 'ignored' } — proves assembler ignores it
    const payload = assemblePayload(mockSession);
    const section = payload.data[6];
    expect(section.order).toBe(8);
    expect(section.name).toBe('Innovation');
    expect(section.content).toEqual({ website_copy: {} });
    expect('someField' in section.content).toBe(false);
  });

  // Case Studies (order 9, data[7]) — emitted last using generatedSections[4]
  it('Case Studies is at payload order 9 (last) using generatedSections[4]', () => {
    const payload = assemblePayload(mockSession);
    const section = payload.data[7];
    expect(section.order).toBe(9);
    expect(section.name).toBe('Case Studies');
    expect(section.modular_row_id).toBe('row-casestudies-001');
  });

  it('Case Studies has correct image_ids with image/logo/logoHover keys', () => {
    const payload = assemblePayload(mockSession);
    const imageIds = payload.data[7].content.image_ids as Record<string, Record<string, string>>;
    expect(imageIds.position_1).toEqual({ image: 'cs1-img', logo: 'cs1-logo', logoHover: 'cs1-logo-hover' });
    expect(imageIds.position_2).toEqual({ image: 'cs2-img', logo: 'cs2-logo', logoHover: 'cs2-logo-hover' });
    expect(imageIds.position_3).toEqual({ image: 'cs3-img', logo: 'cs3-logo', logoHover: 'cs3-logo-hover' });
  });

  it('Case Studies with 2 entries emits only position_1 and position_2', () => {
    const session = {
      ...mockSession,
      case_studies: mockSession.case_studies.slice(0, 2),
    };
    const payload = assemblePayload(session);
    const imageIds = payload.data[7].content.image_ids as Record<string, Record<string, string>>;
    expect(Object.keys(imageIds)).toHaveLength(2);
    expect(imageIds.position_1).toBeDefined();
    expect(imageIds.position_2).toBeDefined();
    expect(imageIds.position_3).toBeUndefined();
  });

  it('Case Studies with no case_studies in session emits section without image_ids key', () => {
    const session = { ...mockSession, case_studies: undefined };
    const payload = assemblePayload(session);
    expect('image_ids' in payload.data[7].content).toBe(false);
  });

  it('locale comes from company_report.language', () => {
    const session = { ...mockSession, company_report: { language: 'es-MX' } };
    const payload = assemblePayload(session);
    expect(payload.locale).toBe('es-MX');
  });

  it('throws if generated_sections does not have exactly 8 entries', () => {
    const session = {
      ...mockSession,
      generated_sections: mockSession.generated_sections.slice(0, 7),
    };
    expect(() => assemblePayload(session)).toThrow('Expected 8 generated sections');
  });
});
```

- [ ] **Step 2: Run tests — confirm they fail against the old assembler**

```bash
cd packages/lambdas/pipeline/build-trigger && npx jest tests/payload-assembler.test.ts --no-coverage 2>&1 | tail -20
```

Expected: FAIL — multiple assertion failures (9 vs 8 sections, wrong keys, etc.).

- [ ] **Step 3: Remove Personas from `SECTION_MANIFEST`**

In `packages/lambdas/pipeline/copy-generation/src/section-generator.ts`, delete this line from the `SECTION_MANIFEST` array:
```typescript
  { order: 9, name: 'Personas',               dataOnly: false, isInnovation: false },
```

The manifest becomes exactly 8 entries ending with Innovation at order 8.

- [ ] **Step 4: Rewrite `payload-assembler.ts`**

Replace the entire content of `packages/lambdas/pipeline/build-trigger/src/payload-assembler.ts` with:

```typescript
export interface BuildPayloadSection {
  order: number;
  name: string;
  section: string;
  modular_row_id: string;
  content: Record<string, unknown>;
}

export interface BuildPayload {
  workflow_type: 'abm';
  company_name: string;
  locale: string;
  source: 'api';
  communication_channel: {
    type: 'slack';
    channel: string;
    thread_ts: null;
    user_id: string;
  };
  data: BuildPayloadSection[];
}

export function assemblePayload(session: Record<string, unknown>): BuildPayload {
  const generatedSections = session.generated_sections as Array<{
    modular_row_id: string;
    content: Record<string, unknown>;
  }>;

  if (!Array.isArray(generatedSections) || generatedSections.length !== 8) {
    throw new Error(
      `Expected 8 generated sections, got ${Array.isArray(generatedSections) ? generatedSections.length : 'non-array'}`
    );
  }

  const sectionImages = session.section_images as {
    features: string[];
    change_mgmt: string[];
    ops_efficiency: string[];
  };

  const makeImageIds = (
    ids: string[],
    wrapper: 'content' | 'media'
  ): Record<string, Record<string, string>> => ({
    position_1: { [wrapper]: ids[0] },
    position_2: { [wrapper]: ids[1] },
    position_3: { [wrapper]: ids[2] },
    position_4: { [wrapper]: ids[3] },
  });

  // Build case study image_ids — emit only positions that have entries
  const caseStudies = (session.case_studies as Array<{
    contentful_id_image: string;
    contentful_id_logo: string;
    contentful_id_logo_hover: string;
  }> | undefined) ?? [];

  const caseStudyImageIds: Record<string, Record<string, string>> = {};
  caseStudies.slice(0, 3).forEach((cs, i) => {
    caseStudyImageIds[`position_${i + 1}`] = {
      image: cs.contentful_id_image,
      logo: cs.contentful_id_logo,
      logoHover: cs.contentful_id_logo_hover,
    };
  });

  // Build Hero website_copy — merge CTA if present
  const heroWebsiteCopy: Record<string, unknown> = {
    ...(generatedSections[0].content.website_copy as Record<string, unknown>),
  };
  if (session.cta_text && session.cta_url) {
    heroWebsiteCopy.CTA_Text = session.cta_text;
    heroWebsiteCopy.CTA_URL = session.cta_url;
  }

  const data: BuildPayloadSection[] = [
    {
      order: 1, name: 'Hero', section: 'Hero',
      modular_row_id: generatedSections[0].modular_row_id,
      content: {
        website_copy: heroWebsiteCopy,
        image_ids: {
          position_1: { content: session.hero_image_contentful_id as string },
          position_2: { content: session.logo_asset_id as string },
        },
      },
    },
    {
      order: 2, name: 'Customer Quote', section: 'Customer Quote',
      modular_row_id: generatedSections[1].modular_row_id,
      content: {
        website_copy: generatedSections[1].content.website_copy,
        image_ids: {
          position_1: { media: session.customer_quote_contentful_id as string },
        },
      },
    },
    {
      order: 3, name: 'The Team', section: 'The Team',
      modular_row_id: generatedSections[2].modular_row_id,
      content: generatedSections[2].content,
    },
    {
      order: 4, name: 'Features', section: 'Features',
      modular_row_id: generatedSections[3].modular_row_id,
      content: {
        website_copy: generatedSections[3].content.website_copy,
        image_ids: makeImageIds(sectionImages.features, 'media'),
      },
    },
    // order 5 intentionally absent — Build API schema has no section at position 5
    {
      order: 6, name: 'Change Management', section: 'Change Management',
      modular_row_id: generatedSections[5].modular_row_id,
      content: {
        website_copy: generatedSections[5].content.website_copy,
        image_ids: makeImageIds(sectionImages.change_mgmt, 'media'),
      },
    },
    {
      order: 7, name: 'Operational Efficiency', section: 'Operational Efficiency',
      modular_row_id: generatedSections[6].modular_row_id,
      content: {
        website_copy: generatedSections[6].content.website_copy,
        image_ids: makeImageIds(sectionImages.ops_efficiency, 'media'),
      },
    },
    {
      order: 8, name: 'Innovation', section: 'Innovation',
      modular_row_id: generatedSections[7].modular_row_id,
      content: { website_copy: {} },
    },
    {
      // generatedSections[4] = Case Studies; emitted last at order 9
      order: 9, name: 'Case Studies', section: 'Case Studies',
      modular_row_id: generatedSections[4].modular_row_id,
      content: {
        website_copy: generatedSections[4].content.website_copy,
        ...(Object.keys(caseStudyImageIds).length > 0 ? { image_ids: caseStudyImageIds } : {}),
      },
    },
  ];

  return {
    workflow_type: 'abm',
    company_name: session.account_name as string,
    locale: (session.company_report as { language: string }).language,
    source: 'api',
    communication_channel: {
      type: 'slack',
      channel: session.slack_channel_id as string,
      thread_ts: null,
      user_id: session.slack_user_id as string,
    },
    data,
  };
}
```

- [ ] **Step 5: Run assembler tests — confirm all pass**

```bash
cd packages/lambdas/pipeline/build-trigger && npx jest tests/payload-assembler.test.ts --no-coverage 2>&1 | tail -15
```

Expected: PASS — all new tests green.

- [ ] **Step 6: Run full build-trigger Lambda test suite**

```bash
cd packages/lambdas/pipeline/build-trigger && npx jest --no-coverage 2>&1 | tail -10
```

Expected: PASS — all Lambda tests.

- [ ] **Step 7: Run full vibe test suite — confirm regression-free**

```bash
cd vibes/microsite-pipeline && npx jest --no-coverage 2>&1 | tail -10
```

Expected: PASS — all tests.

- [ ] **Step 8: Commit both changes together**

```bash
git add packages/lambdas/pipeline/copy-generation/src/section-generator.ts \
        packages/lambdas/pipeline/build-trigger/src/payload-assembler.ts \
        packages/lambdas/pipeline/build-trigger/tests/payload-assembler.test.ts
git commit -m "fix(pipeline): remove Personas, fix payload format — CTA in Hero, media key, Innovation content, Case Studies at order 9 with image_ids"
```

---

## Final Verification

- [ ] **Run all tests across both packages**

```bash
cd vibes/microsite-pipeline && npx jest --no-coverage 2>&1 | tail -5
cd packages/lambdas/pipeline/build-trigger && npx jest --no-coverage 2>&1 | tail -5
```

Expected: both PASS with 0 failures.
