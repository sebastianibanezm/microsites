# Phase 7: Copy Generation — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the CopyGeneration Lambda that processes all 9 sections sequentially — for each: draft SamsaraGPT question, query SamsaraGPT, generate copy with Claude, format into section JSON schema — storing all copy in DynamoDB and sending a single Slack progress update on completion.

**Architecture:** Single Lambda function that loops over 9 sections sequentially. Loads section templates from Airtable at the start (one batch read). Makes 9 × 3 Claude/SamsaraGPT API calls in sequence. Writes all generated copy to DynamoDB. The Innovation section is always sent with `"content": {}` — no copy generated.

**Tech Stack:** @anthropic-ai/sdk, airtable npm package, node-fetch (SamsaraGPT), @aws-sdk/client-dynamodb, Jest

---

## Prerequisites

Phases 1–6 must be complete. Verify:

```bash
aws cloudformation describe-stacks --stack-name MicrositeAgentStack --query 'Stacks[0].StackStatus'
# Expected: "CREATE_COMPLETE" or "UPDATE_COMPLETE"
```

All of the following must exist:

- DynamoDB table: `microsite-sessions` — with `company_report`, `team`, `customer_quote_contentful_id`, `case_studies` stored at `SESSION#<job_id>`
- Airtable base with table: `section_templates` — fields: `section_name`, `copy_instructions`, `writing_guidelines`, `json_schema`, `modular_row_id_staging`, `modular_row_id_production`
- Step Functions state machine with `CopyGeneration` state stub
- Secrets Manager secrets: `microsite/anthropic` (key: `api_key`), `microsite/airtable` (key: `api_key`, `base_id`), `microsite/samsaragpt` (key: `api_key`, `base_url`), `microsite/slack` (keys: `bot_token`, `signing_secret`)
- `packages/shared/src/types.ts` — `CompanyReport`, `CaseStudy`, `CustomerQuote` types from Phase 6

---

## File Map

```
packages/
  lambdas/
    pipeline/
      copy-generation/
        src/
          index.ts                  ← CREATE: Lambda handler entry point
          section-generator.ts      ← CREATE: orchestrates flow for a single section
          question-drafter.ts       ← CREATE: Claude drafts SamsaraGPT question
          copy-writer.ts            ← CREATE: Claude generates free-text copy
          json-formatter.ts         ← CREATE: Claude formats copy into section JSON schema
          samsaragpt-client.ts      ← CREATE: POST to SamsaraGPT with stub fallback
        tests/
          index.test.ts             ← CREATE
          section-generator.test.ts ← CREATE
          question-drafter.test.ts  ← CREATE
          copy-writer.test.ts       ← CREATE
          json-formatter.test.ts    ← CREATE
  shared/
    src/
      types.ts                      ← MODIFY: add GeneratedSection, SectionTemplate types
      airtable-client.ts            ← MODIFY: add getSectionTemplates()
```

---

## Task 1 — Extend shared types

**Files:** `packages/shared/src/types.ts`

- [ ] Add `SectionTemplate` type (row from Airtable `section_templates` table):

```typescript
export interface SectionTemplate {
  airtable_record_id: string;
  section_name: string;
  copy_instructions: string;
  writing_guidelines: string;
  json_schema: string; // raw JSON string — parsed at runtime by json-formatter
  modular_row_id_staging: string;
  modular_row_id_production: string;
}
```

- [ ] Add `GeneratedSection` type (stored in DynamoDB `generated_sections` array):

```typescript
export interface GeneratedSection {
  order: number;
  name: string;
  section: string;
  modular_row_id: string;
  content: Record<string, unknown>; // matches the section's json_schema
}
```

- [ ] Add `CopyGenerationEvent` type (shape of event passed by Step Functions):

```typescript
export interface CopyGenerationEvent {
  job_id: string;
  slack_user_id: string;
  slack_channel_id: string;
}
```

---

## Task 2 — Add getSectionTemplates to Airtable client

**Files:** `packages/shared/src/airtable-client.ts`

- [ ] Implement `getSectionTemplates(): Promise<SectionTemplate[]>`:
  - Fetch all records from `section_templates` table
  - Return array of `SectionTemplate` — include all rows (callers filter by `section_name`)
  - Throw on Airtable API error (never swallow)

```typescript
export async function getSectionTemplates(): Promise<SectionTemplate[]> {
  const base = await getBase();
  const records = await base('section_templates').select().all();
  return records.map((r) => ({
    airtable_record_id: r.id,
    section_name: String(r.fields['section_name'] ?? ''),
    copy_instructions: String(r.fields['copy_instructions'] ?? ''),
    writing_guidelines: String(r.fields['writing_guidelines'] ?? ''),
    json_schema: String(r.fields['json_schema'] ?? '{}'),
    modular_row_id_staging: String(r.fields['modular_row_id_staging'] ?? ''),
    modular_row_id_production: String(r.fields['modular_row_id_production'] ?? ''),
  }));
}
```

- [ ] Add unit test in `packages/shared/src/__tests__/airtable-client.test.ts`:
  - Mock `airtable` module
  - Test `getSectionTemplates` — maps all 9 rows, returns correct field values

---

## Task 3 — Implement SamsaraGPT client

**Files:** `packages/lambdas/pipeline/copy-generation/src/samsaragpt-client.ts`

- [ ] Implement `querySamsaraGPT(question: string, accountName: string): Promise<string>`:
  - POST to `${base_url}/api/samsaragpt/query`
  - Returns `response` string from the API
  - On non-2xx or timeout >30s: throw `Error` with message `"SamsaraGPT unavailable: <status>"`
  - Callers catch this and fall back to an empty string (treated as "no GPT context")

```typescript
import { getSecret } from '../../../../shared/src/secrets';

export async function querySamsaraGPT(
  question: string,
  accountName: string
): Promise<string> {
  const { api_key, base_url } = await getSecret('microsite/samsaragpt');

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);

  try {
    const res = await fetch(`${base_url}/api/samsaragpt/query`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${api_key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ account_name: accountName, query: question }),
      signal: controller.signal,
    });

    if (!res.ok) throw new Error(`SamsaraGPT unavailable: ${res.status}`);
    const data = (await res.json()) as { response: string };
    return data.response;
  } finally {
    clearTimeout(timeout);
  }
}
```

---

## Task 4 — Write failing tests for question-drafter.ts

**Files:** `packages/lambdas/pipeline/copy-generation/tests/question-drafter.test.ts`

- [ ] Mock: `@anthropic-ai/sdk`, `../../../../shared/src/secrets`

- [ ] Test: **prompt contains section name and company report context**
  - Setup: call `draftQuestion({ sectionName: 'Features', companyReport: { account_name: 'Acme Corp', industry: 'Logistics', ...}, copyInstructions: 'Focus on fleet visibility' })`
  - Assert: Claude `messages.create` was called once
  - Assert: the `messages` array passed to Claude contains `'Features'`, `'Acme Corp'`, `'Logistics'`, and `'Focus on fleet visibility'`
  - Assert: return value is a non-empty string (the question)

- [ ] Test: **prompt contains industry field**
  - Assert: the user message content includes `report.industry`

- [ ] Test: **Claude returns a question string (not JSON)**
  - Mock Claude to return `"What fleet visibility challenges does Acme Corp face?"`
  - Assert: function returns that exact string

- [ ] Test: **Claude API error propagates**
  - Mock `messages.create` to throw `new Error('API timeout')`
  - Assert: `draftQuestion` throws (does not swallow)

Run tests to confirm they fail:

```bash
cd packages/lambdas/pipeline/copy-generation
npx jest tests/question-drafter.test.ts
# Expected: all tests FAIL (implementation not yet written)
```

---

## Task 5 — Implement question-drafter.ts

**Files:** `packages/lambdas/pipeline/copy-generation/src/question-drafter.ts`

- [ ] Implement `draftQuestion(params: { sectionName: string; companyReport: CompanyReport; copyInstructions: string }): Promise<string>`:

```typescript
import Anthropic from '@anthropic-ai/sdk';
import { getSecret } from '../../../../shared/src/secrets';
import { CompanyReport } from '../../../../shared/src/types';

export async function draftQuestion(params: {
  sectionName: string;
  companyReport: CompanyReport;
  copyInstructions: string;
}): Promise<string> {
  const { sectionName, companyReport, copyInstructions } = params;
  const { api_key } = await getSecret('microsite/anthropic');
  const anthropic = new Anthropic({ apiKey: api_key });

  const prompt = `You are preparing a targeted question to query SamsaraGPT about a specific microsite section.

Company Profile:
- Account: ${companyReport.account_name}
- Industry: ${companyReport.industry}
- Segment: ${companyReport.segment}
- Region: ${companyReport.region}

Section: ${sectionName}
Copy instructions for this section: ${copyInstructions}

Draft a single, specific question to ask SamsaraGPT that will return the most useful product and account context for writing compelling copy for the "${sectionName}" section of this microsite.

Respond with ONLY the question — no preamble, no quotes, no explanation.`;

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 256,
    messages: [{ role: 'user', content: prompt }],
  });

  return (response.content[0] as { type: 'text'; text: string }).text.trim();
}
```

---

## Task 6 — Pass question-drafter tests

- [ ] Run tests and confirm all pass:

```bash
cd packages/lambdas/pipeline/copy-generation
npx jest tests/question-drafter.test.ts
# Expected: all tests PASS, 0 failures
```

---

## Task 7 — Write failing tests for copy-writer.ts

**Files:** `packages/lambdas/pipeline/copy-generation/tests/copy-writer.test.ts`

- [ ] Mock: `@anthropic-ai/sdk`, `../../../../shared/src/secrets`

- [ ] Test: **system prompt contains the language parameter**
  - Call `writeCopy({ ..., language: 'es-MX', ... })`
  - Assert: Claude `messages.create` was called with `system` string containing `'es-MX'`

- [ ] Test: **system prompt uses the "Write in <language>" instruction**
  - Assert: system prompt matches `"Write in es-MX"` (or contains that phrase)

- [ ] Test: **user message includes SamsaraGPT response context**
  - Call with `samsaraGptResponse: "Fleet managers face X, Y, Z challenges"`
  - Assert: user message contains `"Fleet managers face X, Y, Z challenges"`

- [ ] Test: **user message includes company report fields**
  - Assert: user message contains `companyReport.account_name` and `companyReport.industry`

- [ ] Test: **user message includes writing guidelines**
  - Assert: user message contains `writingGuidelines`

- [ ] Test: **empty samsaraGptResponse is handled gracefully**
  - Call with `samsaraGptResponse: ""`
  - Assert: Claude is still called (no throw) — empty GPT context is allowed

- [ ] Test: **returns the Claude response text**
  - Mock Claude to return `"## Hero Copy\n\nDrive smarter with Samsara."`
  - Assert: function returns that exact string

Run tests to confirm they fail:

```bash
npx jest tests/copy-writer.test.ts
# Expected: all tests FAIL
```

---

## Task 8 — Implement copy-writer.ts

**Files:** `packages/lambdas/pipeline/copy-generation/src/copy-writer.ts`

- [ ] Implement `writeCopy(params: { companyReport: CompanyReport; samsaraGptResponse: string; copyInstructions: string; writingGuidelines: string; language: string; sectionName: string }): Promise<string>`:

```typescript
import Anthropic from '@anthropic-ai/sdk';
import { getSecret } from '../../../../shared/src/secrets';
import { CompanyReport } from '../../../../shared/src/types';

export async function writeCopy(params: {
  companyReport: CompanyReport;
  samsaraGptResponse: string;
  copyInstructions: string;
  writingGuidelines: string;
  language: string;
  sectionName: string;
}): Promise<string> {
  const {
    companyReport,
    samsaraGptResponse,
    copyInstructions,
    writingGuidelines,
    language,
    sectionName,
  } = params;

  const { api_key } = await getSecret('microsite/anthropic');
  const anthropic = new Anthropic({ apiKey: api_key });

  const systemPrompt = `Write compelling B2B marketing copy for a Samsara custom microsite. Write in ${language}. Follow the writing guidelines exactly. Be specific to this account.`;

  const userMessage = `You are writing copy for the "${sectionName}" section of a custom Samsara microsite.

Company Profile:
- Account: ${companyReport.account_name}
- Industry: ${companyReport.industry}
- Segment: ${companyReport.segment}
- Region: ${companyReport.region}
- Language: ${language}

Copy Instructions:
${copyInstructions}

Writing Guidelines:
${writingGuidelines}

SamsaraGPT Product Context:
${samsaraGptResponse || '(No SamsaraGPT context available — use general Samsara product knowledge for this industry.)'}

Write the copy for this section in free-text markdown. Be specific to this account. Follow the writing guidelines exactly.`;

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 1024,
    system: systemPrompt,
    messages: [{ role: 'user', content: userMessage }],
  });

  return (response.content[0] as { type: 'text'; text: string }).text.trim();
}
```

---

## Task 9 — Pass copy-writer tests

- [ ] Run tests and confirm all pass:

```bash
npx jest tests/copy-writer.test.ts
# Expected: all tests PASS, 0 failures
```

---

## Task 10 — Write failing tests for json-formatter.ts

**Files:** `packages/lambdas/pipeline/copy-generation/tests/json-formatter.test.ts`

- [ ] Mock: `@anthropic-ai/sdk`, `../../../../shared/src/secrets`

- [ ] Test: **returns valid JSON object matching the schema**
  - Setup: Claude returns a valid JSON string for a Hero section
  - Assert: `formatAsJson` returns a parsed JavaScript object (not a string)
  - Assert: `JSON.parse` on the return value does not throw

- [ ] Test: **retry on first parse failure**
  - Mock Claude: first call returns `"invalid json {"`, second call returns `'{"Hero_Tagline":"test"}'`
  - Assert: Claude `messages.create` called exactly twice
  - Assert: second call's user message contains `"JSON.parse failed"` or similar error feedback
  - Assert: function returns the parsed object from the second call

- [ ] Test: **throws after second consecutive parse failure**
  - Mock Claude: both calls return malformed JSON
  - Assert: throws `Error` with message containing `"Failed to format section JSON after retry"`

- [ ] Test: **Claude response includes markdown code fences — strips them before parsing**
  - Mock Claude to return `` ```json\n{"Hero_Tagline":"test"}\n``` ``
  - Assert: code fences are stripped and `JSON.parse` succeeds

- [ ] Test: **json_schema is passed in the prompt**
  - Assert: the user message sent to Claude contains the `jsonSchema` string

Run tests to confirm they fail:

```bash
npx jest tests/json-formatter.test.ts
# Expected: all tests FAIL
```

---

## Task 11 — Implement json-formatter.ts

**Files:** `packages/lambdas/pipeline/copy-generation/src/json-formatter.ts`

- [ ] Implement `formatAsJson(params: { freeCopy: string; jsonSchema: string; sectionName: string }): Promise<Record<string, unknown>>`:

```typescript
import Anthropic from '@anthropic-ai/sdk';
import { getSecret } from '../../../../shared/src/secrets';

function stripCodeFences(text: string): string {
  return text.replace(/^```(?:json)?\n?/m, '').replace(/\n?```$/m, '').trim();
}

async function callClaude(
  anthropic: Anthropic,
  freeCopy: string,
  jsonSchema: string,
  sectionName: string,
  priorError?: string
): Promise<string> {
  const errorContext = priorError
    ? `\n\nIMPORTANT: Your previous response could not be parsed as JSON. Error: ${priorError}\nFix the JSON and respond with ONLY a valid JSON object — no markdown, no explanation.`
    : '';

  const prompt = `You are converting free-text marketing copy into a structured JSON object for a Samsara microsite section.

Section: ${sectionName}

JSON Schema (your output must match this structure exactly):
${jsonSchema}

Free-text copy to format:
${freeCopy}

Respond with ONLY a valid JSON object — no markdown code fences, no explanation, no preamble.${errorContext}`;

  const response = await anthropic.messages.create({
    model: 'claude-opus-4-5',
    max_tokens: 1024,
    messages: [{ role: 'user', content: prompt }],
  });

  return (response.content[0] as { type: 'text'; text: string }).text.trim();
}

export async function formatAsJson(params: {
  freeCopy: string;
  jsonSchema: string;
  sectionName: string;
}): Promise<Record<string, unknown>> {
  const { freeCopy, jsonSchema, sectionName } = params;
  const { api_key } = await getSecret('microsite/anthropic');
  const anthropic = new Anthropic({ apiKey: api_key });

  // Attempt 1
  const rawText = await callClaude(anthropic, freeCopy, jsonSchema, sectionName);
  const cleaned = stripCodeFences(rawText);

  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch (firstError) {
    const errorMessage = firstError instanceof Error ? firstError.message : String(firstError);

    // Attempt 2: retry with explicit error feedback
    const retryText = await callClaude(
      anthropic,
      freeCopy,
      jsonSchema,
      sectionName,
      `JSON.parse failed: ${errorMessage}. Raw text was: ${cleaned}`
    );
    const retryCleaned = stripCodeFences(retryText);

    try {
      return JSON.parse(retryCleaned) as Record<string, unknown>;
    } catch {
      throw new Error(
        `Failed to format section JSON after retry for section "${sectionName}". Last output: ${retryCleaned}`
      );
    }
  }
}
```

---

## Task 12 — Pass json-formatter tests

- [ ] Run tests and confirm all pass:

```bash
npx jest tests/json-formatter.test.ts
# Expected: all tests PASS, 0 failures
```

---

## Task 13 — Write failing tests for section-generator.ts

**Files:** `packages/lambdas/pipeline/copy-generation/tests/section-generator.test.ts`

- [ ] Mock: `../src/question-drafter`, `../src/copy-writer`, `../src/json-formatter`, `../src/samsaragpt-client`, `../../../../shared/src/secrets`

- [ ] Test: **full section flow — all 3 Claude calls made in order**
  - Setup: `order=1, sectionName='Hero'`
  - Assert: `draftQuestion` called with `sectionName='Hero'`, `companyReport`, `copyInstructions`
  - Assert: `querySamsaraGPT` called with the drafted question
  - Assert: `writeCopy` called with `samsaraGptResponse` from GPT, `companyReport`, `language`
  - Assert: `formatAsJson` called with copy output and `jsonSchema`
  - Assert: returned `GeneratedSection` has `order=1`, `name='Hero'`, `section='Hero'`, non-empty `modular_row_id`, and `content` matching parsed JSON

- [ ] Test: **Innovation section — skipped entirely**
  - Setup: `order=8, sectionName='Innovation'`
  - Assert: `draftQuestion` NOT called
  - Assert: `querySamsaraGPT` NOT called
  - Assert: `writeCopy` NOT called
  - Assert: `formatAsJson` NOT called
  - Assert: returned object is `{ order: 8, name: 'Innovation', section: 'Innovation', modular_row_id: '<from template>', content: {} }`

- [ ] Test: **Customer Quote section — no creative copy, data format only**
  - Setup: `order=2, sectionName='Customer Quote'`; session has `customer_quote` with `quote_text` and `company`
  - Assert: `writeCopy` NOT called
  - Assert: `formatAsJson` called with data containing `quote_text` and `company` (not Claude-generated prose)
  - Assert: returned `content` contains the quote text and attribution

- [ ] Test: **Case Studies section — data format, no creative copy**
  - Setup: `order=5, sectionName='Case Studies'`; session has `case_studies` array of 3
  - Assert: `writeCopy` NOT called
  - Assert: `formatAsJson` called with the 3 case study records serialized as text
  - Assert: returned `content` is non-empty

- [ ] Test: **The Team section — team data from session, headshots as name placeholders**
  - Setup: `order=3, sectionName='The Team'`; session has `team` array with 2 members
  - Assert: `writeCopy` NOT called (team uses data formatting, not creative copy)
  - Assert: `formatAsJson` called with team member names and titles
  - Assert: returned `content` contains team member names (not contentful_id for headshots — those are placeholder strings)

- [ ] Test: **SamsaraGPT unavailable — falls back gracefully**
  - Mock `querySamsaraGPT` to throw
  - Assert: `writeCopy` is still called with `samsaraGptResponse: ""`
  - Assert: function does not throw; returns a valid `GeneratedSection`

- [ ] Test: **json-formatter retry is transparent to section-generator**
  - Mock `formatAsJson` to succeed (section-generator doesn't need to know about retries)
  - Assert: returned `content` is whatever `formatAsJson` returns

Run tests to confirm they fail:

```bash
npx jest tests/section-generator.test.ts
# Expected: all tests FAIL
```

---

## Task 14 — Implement section-generator.ts

**Files:** `packages/lambdas/pipeline/copy-generation/src/section-generator.ts`

- [ ] Define the ordered section manifest:

```typescript
import { draftQuestion } from './question-drafter';
import { writeCopy } from './copy-writer';
import { formatAsJson } from './json-formatter';
import { querySamsaraGPT } from './samsaragpt-client';
import {
  CompanyReport,
  GeneratedSection,
  SectionTemplate,
  CaseStudy,
  CustomerQuote,
} from '../../../../shared/src/types';

// The 9 sections in display order.
// Sections marked dataOnly skip creative copy generation.
// The Innovation section is fully static.
const SECTION_MANIFEST = [
  { order: 1, name: 'Hero',                  dataOnly: false, isInnovation: false },
  { order: 2, name: 'Customer Quote',        dataOnly: true,  isInnovation: false },
  { order: 3, name: 'The Team',              dataOnly: true,  isInnovation: false },
  { order: 4, name: 'Features',              dataOnly: false, isInnovation: false },
  { order: 5, name: 'Case Studies',          dataOnly: true,  isInnovation: false },
  { order: 6, name: 'Change Management',     dataOnly: false, isInnovation: false },
  { order: 7, name: 'Operational Efficiency',dataOnly: false, isInnovation: false },
  { order: 8, name: 'Innovation',            dataOnly: false, isInnovation: true  },
  { order: 9, name: 'Personas',              dataOnly: false, isInnovation: false },
] as const;

export type SectionManifestEntry = typeof SECTION_MANIFEST[number];
```

- [ ] Implement helper `buildDataCopy(sectionName: string, session: Record<string, unknown>): string` — serializes data-only sections into a text block for `formatAsJson`:

```typescript
function buildDataCopy(
  sectionName: string,
  session: Record<string, unknown>
): string {
  if (sectionName === 'Customer Quote') {
    const q = session.customer_quote as CustomerQuote | undefined;
    if (!q) throw new Error('Customer Quote data not found in session');
    return `Quote: "${q.quote_text}"\nCompany: ${q.company}`;
  }

  if (sectionName === 'The Team') {
    const team = session.team as Array<{ name: string; title: string }> | undefined;
    if (!team || team.length === 0) throw new Error('Team data not found in session');
    const lines = team.map((m) => `- ${m.name}, ${m.title}`).join('\n');
    return `Team members (headshot images resolved by Contentful agent using these names):\n${lines}`;
  }

  if (sectionName === 'Case Studies') {
    const cs = session.case_studies as CaseStudy[] | undefined;
    if (!cs || cs.length < 3) throw new Error('Case Studies data not found in session (need 3)');
    return cs
      .map(
        (c, i) =>
          `Case Study ${i + 1}:\n- Company: ${c.company}\n- Metric: ${c.metric_title}: ${c.metric_value}\n- URL: ${c.url}`
      )
      .join('\n\n');
  }

  throw new Error(`buildDataCopy called for unexpected section: ${sectionName}`);
}
```

- [ ] Implement main `generateSection(params: { entry: SectionManifestEntry; template: SectionTemplate; companyReport: CompanyReport; language: string; session: Record<string, unknown> }): Promise<GeneratedSection>`:

```typescript
export async function generateSection(params: {
  entry: SectionManifestEntry;
  template: SectionTemplate;
  companyReport: CompanyReport;
  language: string;
  session: Record<string, unknown>;
}): Promise<GeneratedSection> {
  const { entry, template, companyReport, language, session } = params;

  // Innovation: always static empty content — no API calls
  if (entry.isInnovation) {
    return {
      order: entry.order,
      name: entry.name,
      section: entry.name,
      modular_row_id: template.modular_row_id_staging,
      content: {},
    };
  }

  // Data-only sections: skip creative copy, use structured session data
  if (entry.dataOnly) {
    const dataCopy = buildDataCopy(entry.name, session);
    const content = await formatAsJson({
      freeCopy: dataCopy,
      jsonSchema: template.json_schema,
      sectionName: entry.name,
    });
    return {
      order: entry.order,
      name: entry.name,
      section: entry.name,
      modular_row_id: template.modular_row_id_staging,
      content,
    };
  }

  // Creative copy sections: draft question → query SamsaraGPT → write copy → format JSON
  const question = await draftQuestion({
    sectionName: entry.name,
    companyReport,
    copyInstructions: template.copy_instructions,
  });

  let samsaraGptResponse = '';
  try {
    samsaraGptResponse = await querySamsaraGPT(question, companyReport.account_name);
  } catch (err) {
    console.warn(`SamsaraGPT unavailable for section "${entry.name}", proceeding without GPT context:`, err);
  }

  const freeCopy = await writeCopy({
    companyReport,
    samsaraGptResponse,
    copyInstructions: template.copy_instructions,
    writingGuidelines: template.writing_guidelines,
    language,
    sectionName: entry.name,
  });

  const content = await formatAsJson({
    freeCopy,
    jsonSchema: template.json_schema,
    sectionName: entry.name,
  });

  return {
    order: entry.order,
    name: entry.name,
    section: entry.name,
    modular_row_id: template.modular_row_id_staging,
    content,
  };
}

export { SECTION_MANIFEST };
```

---

## Task 15 — Pass section-generator tests

- [ ] Run tests and confirm all pass:

```bash
npx jest tests/section-generator.test.ts
# Expected: all tests PASS, 0 failures
```

---

## Task 16 — Write failing test for index.ts

**Files:** `packages/lambdas/pipeline/copy-generation/tests/index.test.ts`

- [ ] Mock: `../../../../shared/src/airtable-client` (`getSectionTemplates`), `../../../../shared/src/dynamodb-client` (`getSession`, `updateSession`), `../../../../shared/src/slack-client` (`sendProgressUpdate`), `../src/section-generator` (`generateSection`)

- [ ] Test: **all 9 sections processed, DynamoDB write called, Slack message sent**
  - Setup: `getSession` returns session with `company_report`, `team`, `customer_quote`, `case_studies`; `getSectionTemplates` returns 9 template rows
  - Mock `generateSection` to return a minimal valid `GeneratedSection` for each call
  - Assert: `generateSection` called exactly 9 times (once per section, in order 1–9)
  - Assert: `updateSession` called once with `{ generated_sections: <array of 9 GeneratedSection objects> }`
  - Assert: `sendProgressUpdate` called once with message `"✅ Copy generated for all 9 sections"`
  - Assert: `sendProgressUpdate` NOT called more than once (no per-section Slack noise)

- [ ] Test: **Innovation section has content: {}**
  - Assert: the `GeneratedSection` stored at index 7 (order=8) has `content` deep-equal to `{}`

- [ ] Test: **sections stored in DynamoDB in order 1–9**
  - Assert: the `generated_sections` array passed to `updateSession` has `order` values `[1, 2, 3, 4, 5, 6, 7, 8, 9]` in that sequence

- [ ] Test: **missing section template throws**
  - Setup: `getSectionTemplates` returns only 8 rows (missing one)
  - Assert: handler throws `Error` with message containing `"Section template not found"`

- [ ] Test: **section-generator error propagates — Lambda fails, no partial DynamoDB write**
  - Mock `generateSection` to throw on the 4th call (Features)
  - Assert: `updateSession` NOT called (no partial write of first 3 sections)
  - Assert: handler throws

Run tests to confirm they fail:

```bash
npx jest tests/index.test.ts
# Expected: all tests FAIL
```

---

## Task 17 — Implement index.ts

**Files:** `packages/lambdas/pipeline/copy-generation/src/index.ts`

- [ ] Implement the Lambda handler:

```typescript
import { getSectionTemplates } from '../../../../shared/src/airtable-client';
import { getSession, updateSession } from '../../../../shared/src/dynamodb-client';
import { sendProgressUpdate } from '../../../../shared/src/slack-client';
import {
  CopyGenerationEvent,
  CompanyReport,
  GeneratedSection,
  SectionTemplate,
} from '../../../../shared/src/types';
import { generateSection, SECTION_MANIFEST } from './section-generator';

// Lambda timeout budget: 15 minutes maximum.
// Timing estimate for the 8 non-Innovation sections (Innovation makes 0 API calls):
//   - 8 sections × 3 Claude/SamsaraGPT calls = 24 total API calls
//   - At ~3s per call = ~72s for API calls alone
//   - Well within the 15-minute Lambda limit even with retries and network overhead.
// The Step Functions state machine must set this Lambda's timeout to PT15M.

export const handler = async (event: CopyGenerationEvent): Promise<void> => {
  const { job_id, slack_user_id, slack_channel_id } = event;

  const session = await getSession(slack_user_id, job_id);
  if (!session) throw new Error(`Session not found: USER#${slack_user_id} SESSION#${job_id}`);

  const companyReport: CompanyReport = session.company_report;
  const language: string = companyReport.language ?? 'en-US';

  // Batch-load all section templates from Airtable (one read, not 9)
  const allTemplates = await getSectionTemplates();

  const generatedSections: GeneratedSection[] = [];

  // Process all 9 sections sequentially — avoids shared-resource conflicts and
  // ensures logical dependency ordering (e.g. Personas can reference earlier sections).
  for (const entry of SECTION_MANIFEST) {
    const template = allTemplates.find(
      (t) => t.section_name.toLowerCase() === entry.name.toLowerCase()
    );

    if (!template) {
      throw new Error(
        `Section template not found in Airtable for section "${entry.name}". ` +
        `Ensure the section_templates table has a row with section_name = "${entry.name}".`
      );
    }

    const generated = await generateSection({
      entry,
      template,
      companyReport,
      language,
      session: session as Record<string, unknown>,
    });

    generatedSections.push(generated);
  }

  // All 9 sections complete — write to DynamoDB in a single call
  await updateSession(slack_user_id, job_id, {
    generated_sections: generatedSections,
    step: 'copy_generation_complete',
  });

  // Single Slack update after all 9 sections — no per-section messages (too noisy)
  await sendProgressUpdate(slack_channel_id, '✅', 'Copy generated for all 9 sections');
};
```

---

## Task 18 — Pass handler test

- [ ] Run tests and confirm all pass:

```bash
npx jest tests/index.test.ts
# Expected: all tests PASS, 0 failures
```

---

## Task 19 — Install dependencies and build

- [ ] Install all required packages for the copy-generation Lambda:

```bash
cd packages/lambdas/pipeline/copy-generation
npm install @anthropic-ai/sdk @aws-sdk/client-dynamodb
npm install --save-dev jest @types/jest ts-jest
```

- [ ] Verify TypeScript compiles without errors:

```bash
cd packages/lambdas/pipeline/copy-generation
npx tsc --noEmit
# Expected: no output (clean build)
```

- [ ] Run all tests together:

```bash
cd packages/lambdas/pipeline/copy-generation
npx jest
# Expected: all 5 test suites pass, 0 failures
```

---

## Task 20 — Deploy via CDK

- [ ] Add the `copy-generation` Lambda function to `infra/lib/microsite-stack.ts`:

```typescript
const copyGenerationFn = new lambda.Function(this, 'CopyGenerationFunction', {
  functionName: 'microsite-copy-generation',
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromAsset(
    path.join(__dirname, '../../packages/lambdas/pipeline/copy-generation'),
    { bundling: { /* esbuild or webpack config matching other pipeline Lambdas */ } }
  ),
  timeout: Duration.minutes(15), // 9 sections × ~3 Claude calls × ~3s each ≈ 81s; 15 min is ample
  environment: {
    SESSIONS_TABLE: sessionsTable.tableName,
  },
});

// IAM: minimum required permissions
sessionsTable.grantReadWriteData(copyGenerationFn);
copyGenerationFn.addToRolePolicy(new iam.PolicyStatement({
  actions: ['secretsmanager:GetSecretValue'],
  resources: [
    `arn:aws:secretsmanager:${this.region}:${this.account}:secret:microsite/*`,
  ],
}));
```

- [ ] Update Step Functions ASL in `infra/lib/state-machine.ts` — replace the `CopyGeneration` stub with the real Lambda invocation, placed sequentially after `AssetResolution` and before `ImageSelection`:

```json
{
  "CopyGeneration": {
    "Type": "Task",
    "Resource": "arn:aws:states:::lambda:invoke",
    "Parameters": {
      "FunctionName": "${CopyGenerationFunctionArn}",
      "Payload.$": "$"
    },
    "ResultPath": "$.copy_generation_result",
    "TimeoutSeconds": 900,
    "Next": "ImageSelection"
  }
}
```

- [ ] Deploy:

```bash
cd infra
npx cdk deploy MicrositeAgentStack
# Expected:
# MicrositeAgentStack: deploying...
# MicrositeAgentStack: deployment complete ✅
```

- [ ] Verify the Lambda is deployed:

```bash
aws lambda get-function --function-name microsite-copy-generation --query 'Configuration.LastModified'
# Expected: timestamp within the last 5 minutes
```

---

## Task 21 — End-to-end test

- [ ] Trigger a full pipeline run via Slack DM through Phase 7:

```
User: new site
Bot:  Ready to build your microsite. What's the account name?
User: CHS Transportation and Logistics
# ... complete input collection and Phases 1–6 ...
Bot:  ✅ Copy generated for all 9 sections
```

- [ ] Confirm Step Functions execution reaches and passes CopyGeneration state:

```bash
aws stepfunctions describe-execution \
  --execution-arn <execution-arn> \
  --query 'status'
# Expected: "RUNNING" (waiting on ImageSelection) or "SUCCEEDED"
```

- [ ] Verify `generated_sections` array in DynamoDB has exactly 9 elements:

```bash
aws dynamodb get-item \
  --table-name microsite-sessions \
  --key '{"pk":{"S":"USER#<your-slack-id>"},"sk":{"S":"SESSION#<job-id>"}}' \
  --query 'Item.generated_sections.L | length(@)'
# Expected: 9
```

- [ ] Verify Innovation section (order=8) has `content: {}`:

```bash
aws dynamodb get-item \
  --table-name microsite-sessions \
  --key '{"pk":{"S":"USER#<your-slack-id>"},"sk":{"S":"SESSION#<job-id>"}}' \
  --query 'Item.generated_sections.L[7].M.content.M'
# Expected: {} (empty map)
```

- [ ] Verify all 9 sections have a non-empty `modular_row_id`:

```bash
# Run in a Node REPL or script:
# const sections = session.generated_sections;
# assert(sections.every(s => s.modular_row_id), 'Missing modular_row_id in one or more sections');
# Expected: no assertion error
```

- [ ] Verify Hero section (order=1) has non-empty `content.website_copy.Hero_Tagline`:

```bash
aws dynamodb get-item \
  --table-name microsite-sessions \
  --key '{"pk":{"S":"USER#<your-slack-id>"},"sk":{"S":"SESSION#<job-id>"}}' \
  --query 'Item.generated_sections.L[0].M.content.M.website_copy.M.Hero_Tagline.S'
# Expected: a non-empty string
```

- [ ] Verify exactly one Slack message was sent for copy generation (no per-section noise):

```
# Check Slack DM thread — should see exactly:
# ✅ Copy generated for all 9 sections
# NOT 9 individual section messages
```

---

## Task 22 — Commit

- [ ] Stage and commit all new files:

```bash
git add \
  packages/shared/src/types.ts \
  packages/shared/src/airtable-client.ts \
  packages/lambdas/pipeline/copy-generation/ \
  infra/lib/microsite-stack.ts \
  infra/lib/state-machine.ts

git commit -m "feat(phase-7): implement sequential 9-section copy generation Lambda

- SamsaraGPT question drafter → GPT query → Claude copy writer → Claude JSON formatter pipeline per section
- Innovation section always returns content: {} with no API calls
- Customer Quote, Case Studies, The Team use session data directly (no creative copy)
- Single Slack update after all 9 sections complete (no per-section noise)
- json-formatter retries once on JSON.parse failure with explicit error feedback to Claude
- SamsaraGPT unavailable falls back to empty context string; writeCopy proceeds with Samsara product knowledge"
```

---

## Definition of Done

Phase 7 is complete when all of the following are true:

- [ ] All unit tests pass across all 5 test files in `copy-generation` (0 failures)
- [ ] TypeScript compiles cleanly with no errors
- [ ] CDK deploy succeeds with no drift
- [ ] `microsite-copy-generation` Lambda visible in AWS Console with recent `LastModified` timestamp
- [ ] End-to-end pipeline run stores `generated_sections` in DynamoDB with exactly 9 elements
- [ ] Innovation section has `content: {}` (no keys)
- [ ] All other sections have non-empty `content` objects with keys matching their `json_schema`
- [ ] All 9 sections have a non-empty `modular_row_id` (from Airtable `section_templates`)
- [ ] Exactly one Slack progress message sent: `"✅ Copy generated for all 9 sections"`
- [ ] No secrets in source code — all credentials via Secrets Manager

---

## Key design decisions

| Decision | Rationale |
|---|---|
| Sequential section processing (not parallel) | Avoids shared-resource conflicts and enables logical ordering. Personas can reference the industry framing established in earlier sections. With 9 × ~3s per call ≈ 81s total, sequential is well within the 15-minute Lambda limit. |
| Single Airtable batch read at Lambda start | Reads all 9 section templates in one API call instead of 9, reducing Airtable rate-limit exposure and Lambda cold-path latency. |
| Innovation section always `content: {}` | Innovation is a fully static Contentful module — no copy is injected. Sending an empty object is the API contract; any copy would be ignored by the renderer. |
| Data-only sections (Customer Quote, Case Studies, The Team) bypass `writeCopy` | These sections render structured data, not prose. Using `formatAsJson` directly on session data is cheaper and more reliable than asking Claude to paraphrase a customer's own quote. |
| json-formatter retries once with error context | A single retry with the parse error fed back to Claude resolves the vast majority of formatting mistakes (trailing commas, missing quotes) without requiring a full section retry. |
| SamsaraGPT unavailable falls back to empty string | The copy quality degrades gracefully — Claude uses its Samsara product knowledge for the industry. The fallback is logged but does not surface to the Slack user (not actionable). |
| No per-section Slack progress updates | 9 messages in quick succession would be noisy and dilute the signal. A single completion message is consistent with how all other pipeline phases report. |
| Claude model: `claude-opus-4-5` | Used for all 3 Claude calls per section. Can be downgraded to Haiku or Sonnet for `question-drafter` (lower-stakes task) if latency or cost becomes a concern. |
