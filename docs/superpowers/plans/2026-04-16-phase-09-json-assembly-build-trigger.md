# Phase 9: JSON Assembly + Build Trigger — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Assemble the complete JSON payload from DynamoDB session data, POST to growth-api.samsara-staging.com/ai/contentful/builds, poll for completion, deliver staging URL via Slack DM, and write an audit record to Airtable.

**Architecture:** Single Lambda function reads all session data from DynamoDB, assembles the payload, calls the build API (with idempotency guard), polls every 15s up to 10 minutes, sends staging URL or error via Slack, writes to Airtable requests table for audit trail.

**Tech Stack:** node-fetch, @aws-sdk/client-dynamodb, @aws-sdk/client-sqs (for Slack), Jest with nock

---

## Prerequisites

Phases 1–8 must be complete. Verify:

```bash
aws cloudformation describe-stacks --stack-name MicrositeAgentStack --query 'Stacks[0].StackStatus'
# Expected: "CREATE_COMPLETE" or "UPDATE_COMPLETE"
```

All of the following must exist in DynamoDB session (`SESSION#<job_id>`) before this Lambda runs:

- `hero_image_contentful_id` — string
- `logo_asset_id` — string (Contentful asset ID from Phase 8 logo compositing)
- `exec_quote_text` — string
- `customer_quote_contentful_id` — string
- `case_studies` — array of 3 objects, each with `contentful_id_image`, `contentful_id_logo`, `contentful_id_logo_hover`
- `team` — array of team member objects
- `generated_sections` — array of 9 objects, each with `modular_row_id` and `content` (including `website_copy`)
- `section_images` — object with keys `features`, `change_mgmt`, `ops_efficiency` (each an array of 4 contentful_ids)
- `company_report.language` — `"en-US"` or `"es-MX"`
- `slack_channel_id`, `slack_user_id`, `account_name`

Airtable `requests` table must exist with fields: `account_name`, `requester_slack_id`, `status`, `staging_url`, `created_at`, `completed_at`.

Secrets Manager must contain:
- `microsite/samsara-build-api` — keys: `token`
- `microsite/airtable` — keys: `api_key`, `base_id`
- `microsite/slack` — keys: `bot_token`

---

## File Map

```
packages/
  lambdas/
    pipeline/
      build-trigger/
        src/
          index.ts                  ← CREATE: Lambda handler entry point
          payload-assembler.ts      ← CREATE: assembles full JSON from DynamoDB session
          build-api-client.ts       ← CREATE: POST + poll growth-api
          audit-writer.ts           ← CREATE: writes to Airtable requests table
        tests/
          payload-assembler.test.ts ← CREATE
          build-api-client.test.ts  ← CREATE
          audit-writer.test.ts      ← CREATE
          index.test.ts             ← CREATE
```

---

## Task 1 — Write failing tests for payload-assembler.ts

**Files:** `packages/lambdas/pipeline/build-trigger/tests/payload-assembler.test.ts`

- [ ] Import types and the (not yet implemented) `assemblePayload` from `../src/payload-assembler`
- [ ] Define a `mockSession` fixture covering all 9 sections. Use this exact shape throughout all tests:

```typescript
const mockSession = {
  account_name: 'CHS Transportation and Logistics',
  slack_channel_id: 'D051G3MHCQ3',
  slack_user_id: 'U051G3MHCQ3',
  hero_image_contentful_id: 'hero-cid-001',
  logo_asset_id: 'logo-cid-001',
  exec_quote_text: 'Samsara helps us move faster.',
  customer_quote_contentful_id: 'quote-cid-001',
  case_studies: [
    {
      company: 'Acme Freight',
      contentful_id_image: 'cs1-img',
      contentful_id_logo: 'cs1-logo',
      contentful_id_logo_hover: 'cs1-logo-hover',
    },
    {
      company: 'Blue Ridge Logistics',
      contentful_id_image: 'cs2-img',
      contentful_id_logo: 'cs2-logo',
      contentful_id_logo_hover: 'cs2-logo-hover',
    },
    {
      company: 'Riverfront Hauling',
      contentful_id_image: 'cs3-img',
      contentful_id_logo: 'cs3-logo',
      contentful_id_logo_hover: 'cs3-logo-hover',
    },
  ],
  team: [
    { name: 'Jane Smith', title: 'VP Operations', is_initiator: true },
    { name: 'Bob Jones', title: 'Account Executive' },
  ],
  company_report: { language: 'en-US' },
  generated_sections: [
    // Section 1: Hero
    {
      modular_row_id: 'row-hero-001',
      content: {
        website_copy: {
          Hero_Tagline: 'Move smarter with Samsara',
          CTA_Text: 'See the platform',
          CTA_URL: 'https://samsara.com',
        },
      },
    },
    // Section 2: Customer Quote
    {
      modular_row_id: 'row-quote-001',
      content: {
        website_copy: {
          Quote_Text: 'Samsara changed everything.',
          Quote_Attribution: 'Jane Smith, CHS Transportation',
        },
      },
    },
    // Section 3: The Team
    {
      modular_row_id: 'row-team-001',
      content: {
        website_copy: {
          Team_Section_Title: 'Your Samsara Team',
          Team_Member_1_Name: 'Jane Smith',
          Team_Member_1_Title: 'VP Operations',
          Team_Member_2_Name: 'Bob Jones',
          Team_Member_2_Title: 'Account Executive',
        },
      },
    },
    // Section 4: Features
    {
      modular_row_id: 'row-features-001',
      content: {
        website_copy: {
          Features_Carousel_Title: 'Purpose-built for your fleet',
          Features_Slide_1_Label: 'Visibility',
          Features_Slide_1_Title: 'Real-time tracking',
          Features_Slide_1_Description: 'See every asset, always.',
          Features_Slide_2_Label: 'Safety',
          Features_Slide_2_Title: 'AI-powered alerts',
          Features_Slide_2_Description: 'Catch risks before they happen.',
          Features_Slide_3_Label: 'Efficiency',
          Features_Slide_3_Title: 'Automated workflows',
          Features_Slide_3_Description: 'Less paperwork, more driving.',
          Features_Slide_4_Label: 'Compliance',
          Features_Slide_4_Title: 'ELD made simple',
          Features_Slide_4_Description: 'Stay compliant without the headache.',
        },
      },
    },
    // Section 5: Case Studies
    {
      modular_row_id: 'row-casestudies-001',
      content: {
        Case_Study_1_Company: 'Acme Freight',
        Case_Study_1_Image: 'cs1-img',
        Case_Study_1_Logo: 'cs1-logo',
        Case_Study_1_Logo_Hover: 'cs1-logo-hover',
        Case_Study_2_Company: 'Blue Ridge Logistics',
        Case_Study_2_Image: 'cs2-img',
        Case_Study_2_Logo: 'cs2-logo',
        Case_Study_2_Logo_Hover: 'cs2-logo-hover',
        Case_Study_3_Company: 'Riverfront Hauling',
        Case_Study_3_Image: 'cs3-img',
        Case_Study_3_Logo: 'cs3-logo',
        Case_Study_3_Logo_Hover: 'cs3-logo-hover',
      },
    },
    // Section 6: Change Management
    {
      modular_row_id: 'row-changemgmt-001',
      content: {
        website_copy: {
          Change_Mgmt_Title: 'Seamless onboarding',
          Change_Mgmt_Description: 'Up and running in days.',
        },
      },
    },
    // Section 7: Operational Efficiency
    {
      modular_row_id: 'row-opseff-001',
      content: {
        website_copy: {
          Ops_Title: 'Cut costs, not corners',
          Ops_Description: 'Trailer utilization up 18%.',
        },
      },
    },
    // Section 8: Innovation
    {
      modular_row_id: 'row-innovation-001',
      content: {},
    },
    // Section 9: Personas
    {
      modular_row_id: 'row-personas-001',
      content: {
        website_copy: {
          Persona_1_Title: 'Fleet Manager',
          Persona_1_Description: 'Full visibility at your fingertips.',
          Persona_2_Title: 'CFO',
          Persona_2_Description: 'ROI you can measure.',
        },
      },
    },
  ],
  section_images: {
    features: ['feat-img-1', 'feat-img-2', 'feat-img-3', 'feat-img-4'],
    change_mgmt: ['cm-img-1', 'cm-img-2', 'cm-img-3', 'cm-img-4'],
    ops_efficiency: ['oe-img-1', 'oe-img-2', 'oe-img-3', 'oe-img-4'],
  },
};
```

- [ ] Test: **top-level payload fields**
  - Call `assemblePayload(mockSession)`
  - Assert `workflow_type === "abm"`
  - Assert `company_name === "CHS Transportation and Logistics"`
  - Assert `locale === "en-US"` (from `company_report.language`)
  - Assert `source === "api"`
  - Assert `communication_channel.type === "slack"`
  - Assert `communication_channel.channel === "D051G3MHCQ3"`
  - Assert `communication_channel.thread_ts === null`
  - Assert `communication_channel.user_id === "U051G3MHCQ3"`

- [ ] Test: **payload contains exactly 9 data sections**
  - Assert `payload.data.length === 9`
  - Assert orders are 1–9 sequentially

- [ ] Test: **Section 1 (Hero) — image_ids use `content` wrapper**
  - Assert `data[0].order === 1`
  - Assert `data[0].name === "Hero"`
  - Assert `data[0].section === "Hero"`
  - Assert `data[0].modular_row_id === "row-hero-001"`
  - Assert `data[0].content.website_copy` equals the Hero website_copy from session
  - Assert `data[0].content.image_ids.position_1 === { content: "hero-cid-001" }`
  - Assert `data[0].content.image_ids.position_2 === { content: "logo-cid-001" }`

- [ ] Test: **Section 2 (Customer Quote) — image_ids use `content` wrapper with quote ID**
  - Assert `data[1].content.image_ids.position_1 === { content: "quote-cid-001" }`

- [ ] Test: **Section 3 (The Team) — content passed through verbatim from generated_sections**
  - Assert `data[2].content` deep-equals `mockSession.generated_sections[2].content`
  - Assert `data[2].content` does NOT have an `image_ids` key added by assembler

- [ ] Test: **Section 4 (Features) — image_ids use `media` wrapper, 4 positions**
  - Assert `data[3].content.image_ids.position_1 === { media: "feat-img-1" }`
  - Assert `data[3].content.image_ids.position_2 === { media: "feat-img-2" }`
  - Assert `data[3].content.image_ids.position_3 === { media: "feat-img-3" }`
  - Assert `data[3].content.image_ids.position_4 === { media: "feat-img-4" }`

- [ ] Test: **Section 5 (Case Studies) — content passed through verbatim**
  - Assert `data[4].content` deep-equals `mockSession.generated_sections[4].content`

- [ ] Test: **Section 6 (Change Management) — image_ids use `media` wrapper, 4 positions**
  - Assert `data[5].content.image_ids.position_1 === { media: "cm-img-1" }`
  - Assert `data[5].content.image_ids.position_2 === { media: "cm-img-2" }`
  - Assert `data[5].content.image_ids.position_3 === { media: "cm-img-3" }`
  - Assert `data[5].content.image_ids.position_4 === { media: "cm-img-4" }`

- [ ] Test: **Section 7 (Operational Efficiency) — image_ids use `media` wrapper, 4 positions**
  - Assert `data[6].content.image_ids.position_1 === { media: "oe-img-1" }`
  - Assert `data[6].content.image_ids.position_4 === { media: "oe-img-4" }`

- [ ] Test: **Section 8 (Innovation) — content is empty object `{}`**
  - Assert `data[7].name === "Innovation"`
  - Assert `data[7].content` deep-equals `{}`
  - Assert `Object.keys(data[7].content).length === 0`

- [ ] Test: **Section 9 (Personas) — content passed through verbatim, no image_ids**
  - Assert `data[8].content` deep-equals `mockSession.generated_sections[8].content`

- [ ] Test: **locale from `company_report.language`**
  - Call with session where `company_report.language = "es-MX"`
  - Assert `payload.locale === "es-MX"`

- [ ] Test: **throws if `generated_sections` length is not 9**
  - Call with session where `generated_sections` has 8 entries
  - Assert throws `Error` containing `"Expected 9 generated sections"`

Run tests to confirm they fail:

```bash
cd packages/lambdas/pipeline/build-trigger
npx jest tests/payload-assembler.test.ts
# Expected: all tests FAIL (implementation not yet written)
```

---

## Task 2 — Implement payload-assembler.ts

**Files:** `packages/lambdas/pipeline/build-trigger/src/payload-assembler.ts`

- [ ] Define types:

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
```

- [ ] Implement `assemblePayload(session: Record<string, unknown>): BuildPayload`:

```typescript
export function assemblePayload(session: Record<string, unknown>): BuildPayload {
  const generatedSections = session.generated_sections as Array<{
    modular_row_id: string;
    content: Record<string, unknown>;
  }>;

  if (!Array.isArray(generatedSections) || generatedSections.length !== 9) {
    throw new Error(
      `Expected 9 generated sections, got ${Array.isArray(generatedSections) ? generatedSections.length : 'non-array'}`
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

  const data: BuildPayloadSection[] = [
    // Section 1: Hero — 2 images, content wrapper
    {
      order: 1,
      name: 'Hero',
      section: 'Hero',
      modular_row_id: generatedSections[0].modular_row_id,
      content: {
        website_copy: generatedSections[0].content.website_copy,
        image_ids: {
          position_1: { content: session.hero_image_contentful_id as string },
          position_2: { content: session.logo_asset_id as string },
        },
      },
    },
    // Section 2: Customer Quote — 1 image, content wrapper
    {
      order: 2,
      name: 'Customer Quote',
      section: 'Customer Quote',
      modular_row_id: generatedSections[1].modular_row_id,
      content: {
        website_copy: generatedSections[1].content.website_copy,
        image_ids: {
          position_1: { content: session.customer_quote_contentful_id as string },
        },
      },
    },
    // Section 3: The Team — headshots resolved by Contentful agent; pass content verbatim
    {
      order: 3,
      name: 'The Team',
      section: 'The Team',
      modular_row_id: generatedSections[2].modular_row_id,
      content: generatedSections[2].content,
    },
    // Section 4: Features — 4 images, media wrapper
    {
      order: 4,
      name: 'Features',
      section: 'Features',
      modular_row_id: generatedSections[3].modular_row_id,
      content: {
        website_copy: generatedSections[3].content.website_copy,
        image_ids: makeImageIds(sectionImages.features, 'media'),
      },
    },
    // Section 5: Case Studies — content pre-assembled with case study IDs; pass verbatim
    {
      order: 5,
      name: 'Case Studies',
      section: 'Case Studies',
      modular_row_id: generatedSections[4].modular_row_id,
      content: generatedSections[4].content,
    },
    // Section 6: Change Management — 4 images, media wrapper
    {
      order: 6,
      name: 'Change Management',
      section: 'Change Management',
      modular_row_id: generatedSections[5].modular_row_id,
      content: {
        website_copy: generatedSections[5].content.website_copy,
        image_ids: makeImageIds(sectionImages.change_mgmt, 'media'),
      },
    },
    // Section 7: Operational Efficiency — 4 images, media wrapper
    {
      order: 7,
      name: 'Operational Efficiency',
      section: 'Operational Efficiency',
      modular_row_id: generatedSections[6].modular_row_id,
      content: {
        website_copy: generatedSections[6].content.website_copy,
        image_ids: makeImageIds(sectionImages.ops_efficiency, 'media'),
      },
    },
    // Section 8: Innovation — always empty content
    {
      order: 8,
      name: 'Innovation',
      section: 'Innovation',
      modular_row_id: generatedSections[7].modular_row_id,
      content: {},
    },
    // Section 9: Personas — no images; pass content verbatim
    {
      order: 9,
      name: 'Personas',
      section: 'Personas',
      modular_row_id: generatedSections[8].modular_row_id,
      content: generatedSections[8].content,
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

---

## Task 3 — Pass assembler tests

- [ ] Run assembler tests and confirm all pass:

```bash
cd packages/lambdas/pipeline/build-trigger
npx jest tests/payload-assembler.test.ts
# Expected: all tests PASS, 0 failures
```

- [ ] Explicitly verify the Innovation section test output — it is the most common error:

```bash
npx jest tests/payload-assembler.test.ts -t "Section 8 (Innovation)"
# Expected: PASS — content: {}
```

---

## Task 4 — Write failing tests for build-api-client.ts

**Files:** `packages/lambdas/pipeline/build-trigger/tests/build-api-client.test.ts`

- [ ] Install nock: `npm install --save-dev nock`

- [ ] Set up nock interceptors and mocks for `dynamodb-client` (`getSession`, `updateSession`) and `secrets` (`getSecret`):

```typescript
import nock from 'nock';
import { submitBuild, pollBuild, runBuildWithPolling } from '../src/build-api-client';

const BUILD_API_BASE = 'https://growth-api.samsara-staging.com';

beforeEach(() => {
  nock.cleanAll();
  jest.resetAllMocks();
});

afterAll(() => {
  nock.restore();
});
```

- [ ] Test: **idempotency guard — skips POST when `build_job_id` already present in session**
  - Setup: `getSession` returns session with `build_job_id: "existing-job-123"`
  - Intercept: do NOT register a nock POST interceptor (it should never be called)
  - Intercept: `GET /ai/contentful/builds/existing-job-123` returns `{ status: "complete", staging_url: "https://staging.samsara.com/microsites/chs" }`
  - Call `runBuildWithPolling({ jobId: "job-id", slackUserId: "user-id", payload: {} })`
  - Assert: `nock.pendingMocks()` is empty (GET was consumed, no POST was made)
  - Assert: function returns `{ staging_url: "https://staging.samsara.com/microsites/chs", build_job_id: "existing-job-123" }`

- [ ] Test: **POST → write job_id to DynamoDB → poll pending → poll building → poll complete**
  - Setup: `getSession` returns session with no `build_job_id`
  - Intercept: `POST /ai/contentful/builds` returns `{ job_id: "new-job-456" }` (status 200)
  - Assert (interleaved with interceptors): `updateSession` is called with `{ build_job_id: "new-job-456" }` BEFORE any GET poll
  - Intercept: `GET /ai/contentful/builds/new-job-456` returns `{ status: "pending" }` on first call
  - Intercept: `GET /ai/contentful/builds/new-job-456` returns `{ status: "building" }` on second call
  - Intercept: `GET /ai/contentful/builds/new-job-456` returns `{ status: "complete", staging_url: "https://staging.samsara.com/microsites/chs" }` on third call
  - Call `runBuildWithPolling(...)`
  - Assert: result contains `staging_url`
  - Assert: `updateSession` was called with `build_job_id` exactly once (before polling started)

- [ ] Test: **build API POST returns 4xx — throws immediately with status code in message**
  - Intercept: `POST /ai/contentful/builds` returns 401
  - Assert: throws `Error` containing `"Build API POST failed: 401"`
  - Assert: `updateSession` is NOT called

- [ ] Test: **build API POST returns 5xx — throws immediately**
  - Intercept: `POST /ai/contentful/builds` returns 500
  - Assert: throws `Error` containing `"Build API POST failed: 500"`

- [ ] Test: **poll returns `failed` status — throws with error from response**
  - Intercept: `POST /ai/contentful/builds` returns `{ job_id: "fail-job-789" }`
  - Intercept: `GET /ai/contentful/builds/fail-job-789` returns `{ status: "failed", error: "Contentful timeout" }`
  - Assert: `runBuildWithPolling` throws (or returns) error containing `"Contentful timeout"`

- [ ] Test: **timeout after 40 polls (10 minutes)**
  - Intercept: `POST /ai/contentful/builds` returns `{ job_id: "slow-job" }`
  - Intercept: 40 × `GET /ai/contentful/builds/slow-job` all return `{ status: "building" }`
  - Use fake timers (`jest.useFakeTimers()`) to advance 15s per poll
  - Assert: `runBuildWithPolling` throws `Error` containing `"timed out after 40 polls"`
  - Assert: GET interceptor was consumed exactly 40 times (`nock.pendingMocks().length === 0`)

- [ ] Test: **Authorization header is sent on both POST and GET**
  - Intercept POST and GET with header assertion: `.matchHeader('authorization', 'Bearer test-token')`
  - Assert: both interceptors are consumed (no `nock.pendingMocks()` remaining)

Run tests to confirm they fail:

```bash
cd packages/lambdas/pipeline/build-trigger
npx jest tests/build-api-client.test.ts
# Expected: all tests FAIL (implementation not yet written)
```

---

## Task 5 — Implement build-api-client.ts

**Files:** `packages/lambdas/pipeline/build-trigger/src/build-api-client.ts`

- [ ] Implement `submitBuild(payload: BuildPayload, token: string): Promise<string>` — POSTs to growth-api, returns `job_id`:

```typescript
import fetch from 'node-fetch';
import { BuildPayload } from './payload-assembler';

export async function submitBuild(payload: BuildPayload, token: string): Promise<string> {
  const res = await fetch('https://growth-api.samsara-staging.com/ai/contentful/builds', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    throw new Error(`Build API POST failed: ${res.status} ${res.statusText}`);
  }

  const data = (await res.json()) as { job_id: string };
  return data.job_id;
}
```

- [ ] Define poll response type:

```typescript
export type BuildStatus = 'pending' | 'building' | 'complete' | 'failed';

export interface PollResponse {
  status: BuildStatus;
  staging_url?: string;
  error?: string;
}
```

- [ ] Implement `pollBuild(jobId: string, token: string): Promise<PollResponse>` — single GET poll, returns raw response:

```typescript
export async function pollBuild(jobId: string, token: string): Promise<PollResponse> {
  const res = await fetch(
    `https://growth-api.samsara-staging.com/ai/contentful/builds/${jobId}`,
    {
      headers: { 'Authorization': `Bearer ${token}` },
    }
  );

  if (!res.ok) {
    throw new Error(`Build API poll failed: ${res.status} ${res.statusText}`);
  }

  return res.json() as Promise<PollResponse>;
}
```

- [ ] Implement `runBuildWithPolling(opts: { payload: BuildPayload; slackUserId: string; jobId: string; token: string; updateSession: (fields: Record<string, unknown>) => Promise<void>; existingBuildJobId?: string; }): Promise<{ staging_url: string; build_job_id: string }>`:

```typescript
const POLL_INTERVAL_MS = 15_000;
const MAX_POLLS = 40; // 40 × 15s = 10 minutes

export async function runBuildWithPolling(opts: {
  payload: BuildPayload;
  slackUserId: string;
  jobId: string;
  token: string;
  updateSession: (fields: Record<string, unknown>) => Promise<void>;
  existingBuildJobId?: string;
}): Promise<{ staging_url: string; build_job_id: string }> {
  const { payload, token, updateSession, existingBuildJobId } = opts;

  // Idempotency guard: skip POST if job already submitted
  let buildJobId: string;
  if (existingBuildJobId) {
    buildJobId = existingBuildJobId;
  } else {
    buildJobId = await submitBuild(payload, token);
    // Write job_id to DynamoDB BEFORE polling — ensures retries skip re-submission
    await updateSession({ build_job_id: buildJobId });
  }

  // Poll loop
  for (let attempt = 1; attempt <= MAX_POLLS; attempt++) {
    await sleep(POLL_INTERVAL_MS);
    const result = await pollBuild(buildJobId, token);

    if (result.status === 'complete') {
      if (!result.staging_url) {
        throw new Error(`Build ${buildJobId} reported complete but returned no staging_url`);
      }
      return { staging_url: result.staging_url, build_job_id: buildJobId };
    }

    if (result.status === 'failed') {
      throw new Error(
        `Build ${buildJobId} failed: ${result.error ?? 'unknown error'}`
      );
    }

    // 'pending' or 'building' — continue polling
  }

  throw new Error(
    `Build ${buildJobId} timed out after ${MAX_POLLS} polls (${(MAX_POLLS * POLL_INTERVAL_MS) / 60_000} minutes)`
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
```

---

## Task 6 — Pass build API client tests

- [ ] Run build API client tests and confirm all pass:

```bash
cd packages/lambdas/pipeline/build-trigger
npx jest tests/build-api-client.test.ts
# Expected: all tests PASS, 0 failures
```

- [ ] Explicitly verify idempotency test — most critical correctness guarantee:

```bash
npx jest tests/build-api-client.test.ts -t "idempotency guard"
# Expected: PASS
```

---

## Task 7 — Write failing tests for audit-writer.ts

**Files:** `packages/lambdas/pipeline/build-trigger/tests/audit-writer.test.ts`

- [ ] Mock the `airtable` module using `jest.mock`:

```typescript
import { writeAuditRecord } from '../src/audit-writer';

jest.mock('airtable');
jest.mock('../../../shared/src/secrets', () => ({
  getSecret: jest.fn().mockResolvedValue({ api_key: 'test-key', base_id: 'appTest123' }),
}));
```

- [ ] Test: **writes correct fields to Airtable `requests` table**
  - Call `writeAuditRecord({ accountName: "CHS Transportation", requesterSlackId: "U051G3MHCQ3", stagingUrl: "https://staging.samsara.com/microsites/chs", status: "completed", createdAt: "2026-04-16T00:00:00Z", completedAt: "2026-04-16T00:04:32Z" })`
  - Assert: Airtable `create` was called with table name `"requests"`
  - Assert: record fields include:
    - `account_name: "CHS Transportation"`
    - `requester_slack_id: "U051G3MHCQ3"`
    - `staging_url: "https://staging.samsara.com/microsites/chs"`
    - `status: "completed"`
    - `created_at: "2026-04-16T00:00:00Z"`
    - `completed_at: "2026-04-16T00:04:32Z"`

- [ ] Test: **throws on Airtable API error — does not swallow**
  - Mock Airtable `create` to call callback with `new Error("Airtable rate limit")`
  - Assert: `writeAuditRecord` throws `Error` containing `"Airtable rate limit"`

- [ ] Test: **writes `status: "failed"` when build failed — no `staging_url` required**
  - Call with `{ status: "failed", stagingUrl: undefined, ... }`
  - Assert: Airtable `create` called; `staging_url` field is undefined or omitted (not empty string)

Run tests to confirm they fail:

```bash
cd packages/lambdas/pipeline/build-trigger
npx jest tests/audit-writer.test.ts
# Expected: all tests FAIL
```

---

## Task 8 — Implement audit-writer.ts

**Files:** `packages/lambdas/pipeline/build-trigger/src/audit-writer.ts`

- [ ] Implement `writeAuditRecord`:

```typescript
import Airtable from 'airtable';
import { getSecret } from '../../../shared/src/secrets';

export interface AuditRecord {
  accountName: string;
  requesterSlackId: string;
  status: 'completed' | 'failed' | 'timeout';
  stagingUrl?: string;
  createdAt: string;
  completedAt?: string;
}

export async function writeAuditRecord(record: AuditRecord): Promise<void> {
  const { api_key, base_id } = await getSecret('microsite/airtable');
  Airtable.configure({ apiKey: api_key });
  const base = new Airtable().base(base_id);

  await new Promise<void>((resolve, reject) => {
    base('requests').create(
      {
        account_name: record.accountName,
        requester_slack_id: record.requesterSlackId,
        status: record.status,
        ...(record.stagingUrl !== undefined && { staging_url: record.stagingUrl }),
        created_at: record.createdAt,
        ...(record.completedAt !== undefined && { completed_at: record.completedAt }),
      },
      (err) => {
        if (err) reject(err);
        else resolve();
      }
    );
  });
}
```

---

## Task 9 — Pass audit writer tests

- [ ] Run audit writer tests:

```bash
cd packages/lambdas/pipeline/build-trigger
npx jest tests/audit-writer.test.ts
# Expected: all tests PASS, 0 failures
```

---

## Task 10 — Write failing integration test for index.ts

**Files:** `packages/lambdas/pipeline/build-trigger/tests/index.test.ts`

This is the full Lambda handler integration test: session read → assemble → idempotency check → POST → write job_id → poll → Slack notify → audit write → session mark complete.

- [ ] Mock all external dependencies: `dynamodb-client`, `secrets`, `slack-client`, `airtable`, `node-fetch`

- [ ] Define a complete mock session object (same shape as `mockSession` in Task 1, plus `job_id`, `status: "active"`):

```typescript
import { handler } from '../src/index';

const mockSession = {
  job_id: 'job-abc-123',
  status: 'active',
  slack_user_id: 'U051G3MHCQ3',
  slack_channel_id: 'D051G3MHCQ3',
  account_name: 'CHS Transportation and Logistics',
  // ... all fields from Task 1 mockSession ...
};

const mockEvent = {
  job_id: 'job-abc-123',
  slack_user_id: 'U051G3MHCQ3',
  slack_channel_id: 'D051G3MHCQ3',
};
```

- [ ] Test: **full success path — session read → assemble → POST → poll complete → Slack DM → Airtable → session updated**
  - Mock `getSession` to return `mockSession` (no `build_job_id`)
  - Mock `getSecret('microsite/samsara-build-api')` to return `{ token: 'test-token' }`
  - Mock `fetch` for POST: returns `{ job_id: "build-001" }`
  - Mock `fetch` for GET (×1): returns `{ status: "complete", staging_url: "https://staging.samsara.com/microsites/chs-transportation" }`
  - Mock `sendDM` to capture arguments
  - Mock `writeAuditRecord` to capture arguments
  - Mock `updateSession` to capture arguments
  - Call `await handler(mockEvent)`
  - Assert: `updateSession` called with `{ build_job_id: "build-001" }` before any GET poll
  - Assert: `sendDM` called with `slack_channel_id` and message containing:
    - `"🎉 Your microsite is ready!"`
    - `"https://staging.samsara.com/microsites/chs-transportation"`
    - `"9 sections"`
    - `"0 manual steps required"`
    - build time string matching `"Built in \d+m \d+s"`
  - Assert: `writeAuditRecord` called with `{ accountName: "CHS Transportation and Logistics", status: "completed", stagingUrl: "https://staging.samsara.com/microsites/chs-transportation" }`
  - Assert: `updateSession` called with `{ status: "completed" }` as last session write

- [ ] Test: **idempotency — `build_job_id` already present in session, skips POST**
  - Mock `getSession` to return session WITH `build_job_id: "existing-build-001"`
  - Mock `fetch` for GET: returns `{ status: "complete", staging_url: "https://staging.samsara.com/microsites/chs" }`
  - Assert: `fetch` was called exactly once (GET only, no POST)
  - Assert: `sendDM` called with staging URL

- [ ] Test: **build failed — sends failure message to Slack, writes failed audit record**
  - Mock POST returns `{ job_id: "fail-build-001" }`
  - Mock GET returns `{ status: "failed", error: "Contentful API timeout" }`
  - Assert: `sendDM` called with message containing:
    - `"❌ Build failed"`
    - `"Contentful API timeout"`
    - `"You can retry by starting a new request"`
  - Assert: `writeAuditRecord` called with `{ status: "failed" }`
  - Assert: `updateSession` called with `{ status: "failed" }`

- [ ] Test: **build timeout — sends timeout message to Slack after 40 polls**
  - Use fake timers to simulate 40 × 15s intervals
  - Mock all 40 GET polls returning `{ status: "building" }`
  - Assert: `sendDM` called with message containing:
    - `"⏱️ Build is taking longer than expected"`
    - Instructions to check back
  - Assert: `writeAuditRecord` called with `{ status: "timeout" }`

- [ ] Test: **build time is computed and included in completion message**
  - Use `jest.spyOn(Date, 'now')` to control elapsed time
  - Simulate 272,000ms elapsed (4 minutes 32 seconds)
  - Assert: `sendDM` message contains `"Built in 4m 32s"`

Run tests to confirm they fail:

```bash
cd packages/lambdas/pipeline/build-trigger
npx jest tests/index.test.ts
# Expected: all tests FAIL
```

---

## Task 11 — Implement index.ts

**Files:** `packages/lambdas/pipeline/build-trigger/src/index.ts`

- [ ] Implement Lambda handler:

```typescript
import { getSession, updateSession } from '../../../shared/src/dynamodb-client';
import { getSecret } from '../../../shared/src/secrets';
import { sendDM } from '../../../shared/src/slack-client';
import { assemblePayload } from './payload-assembler';
import { runBuildWithPolling } from './build-api-client';
import { writeAuditRecord } from './audit-writer';

interface BuildTriggerEvent {
  job_id: string;
  slack_user_id: string;
  slack_channel_id: string;
}

export const handler = async (event: BuildTriggerEvent): Promise<void> => {
  const { job_id, slack_user_id, slack_channel_id } = event;
  const startTime = Date.now();

  const session = await getSession(slack_user_id, job_id);
  if (!session) throw new Error(`Session not found: USER#${slack_user_id} SESSION#${job_id}`);

  const { token } = await getSecret('microsite/samsara-build-api');

  const payload = assemblePayload(session);

  let staging_url: string;
  let build_job_id: string;
  let buildStatus: 'completed' | 'failed' | 'timeout' = 'completed';
  let buildError: string | undefined;

  try {
    const result = await runBuildWithPolling({
      payload,
      slackUserId: slack_user_id,
      jobId: job_id,
      token,
      updateSession: (fields) => updateSession(slack_user_id, job_id, fields),
      existingBuildJobId: session.build_job_id as string | undefined,
    });

    staging_url = result.staging_url;
    build_job_id = result.build_job_id;
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : String(err);
    const isTimeout = errorMessage.includes('timed out after');

    buildStatus = isTimeout ? 'timeout' : 'failed';
    buildError = errorMessage;

    if (isTimeout) {
      await sendDM(
        slack_channel_id,
        `⏱️ Build is taking longer than expected. Check back at: https://growth-api.samsara-staging.com — or start a new request if this persists.`
      );
    } else {
      await sendDM(
        slack_channel_id,
        `❌ Build failed: ${errorMessage}. You can retry by starting a new request.`
      );
    }

    await writeAuditRecord({
      accountName: session.account_name as string,
      requesterSlackId: slack_user_id,
      status: buildStatus,
      createdAt: new Date(startTime).toISOString(),
      completedAt: new Date().toISOString(),
    });

    await updateSession(slack_user_id, job_id, { status: buildStatus === 'timeout' ? 'failed' : 'failed' });
    return;
  }

  // Success path
  const elapsedMs = Date.now() - startTime;
  const elapsedSec = Math.floor(elapsedMs / 1000);
  const minutes = Math.floor(elapsedSec / 60);
  const seconds = elapsedSec % 60;
  const builtInText = `Built in ${minutes}m ${seconds}s · 9 sections · 0 manual steps required`;

  await sendDM(
    slack_channel_id,
    `🎉 Your microsite is ready!\n👉 ${staging_url}\n\n${builtInText}`
  );

  await writeAuditRecord({
    accountName: session.account_name as string,
    requesterSlackId: slack_user_id,
    status: 'completed',
    stagingUrl: staging_url,
    createdAt: new Date(startTime).toISOString(),
    completedAt: new Date().toISOString(),
  });

  await updateSession(slack_user_id, job_id, { status: 'completed' });
};
```

---

## Task 12 — Pass handler test

- [ ] Run all tests in the package:

```bash
cd packages/lambdas/pipeline/build-trigger
npx jest
# Expected: all test suites PASS, 0 failures
# Expected output:
#   PASS tests/payload-assembler.test.ts
#   PASS tests/build-api-client.test.ts
#   PASS tests/audit-writer.test.ts
#   PASS tests/index.test.ts
#   Test Suites: 4 passed, 4 total
#   Tests:       XX passed, 0 failed
```

- [ ] Verify TypeScript compiles cleanly:

```bash
cd packages/lambdas/pipeline/build-trigger
npx tsc --noEmit
# Expected: no output (clean build)
```

---

## Task 13 — Deploy via CDK

- [ ] Add `BuildTriggerFunction` to `infra/lib/microsite-stack.ts`:

```typescript
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as path from 'path';
import { Duration } from 'aws-cdk-lib';

const buildTriggerFn = new lambda.Function(this, 'BuildTriggerFunction', {
  functionName: 'microsite-build-trigger',
  runtime: lambda.Runtime.NODEJS_20_X,
  handler: 'index.handler',
  code: lambda.Code.fromAsset(
    path.join(__dirname, '../../packages/lambdas/pipeline/build-trigger'),
    {
      bundling: {
        image: lambda.Runtime.NODEJS_20_X.bundlingImage,
        command: [
          'bash', '-c',
          'npm ci && npm run build && cp -r dist/* /asset-output/ && cp -r node_modules /asset-output/',
        ],
      },
    }
  ),
  timeout: Duration.minutes(14), // polling loop: up to 10 min + assembly overhead
  environment: {
    SESSIONS_TABLE: sessionsTable.tableName,
  },
});

// IAM: read + write session
sessionsTable.grantReadWriteData(buildTriggerFn);

// IAM: Secrets Manager — build API token, Airtable, Slack
buildTriggerFn.addToRolePolicy(
  new iam.PolicyStatement({
    actions: ['secretsmanager:GetSecretValue'],
    resources: [
      `arn:aws:secretsmanager:${this.region}:${this.account}:secret:microsite/samsara-build-api*`,
      `arn:aws:secretsmanager:${this.region}:${this.account}:secret:microsite/airtable*`,
      `arn:aws:secretsmanager:${this.region}:${this.account}:secret:microsite/slack*`,
    ],
  })
);
```

- [ ] Wire `BuildTrigger` state into the Step Functions ASL after `ImageSelection`:

```json
"BuildTrigger": {
  "Type": "Task",
  "Resource": "arn:aws:states:::lambda:invoke",
  "Parameters": {
    "FunctionName": "${BuildTriggerFunctionArn}",
    "Payload": {
      "job_id.$": "$.job_id",
      "slack_user_id.$": "$.slack_user_id",
      "slack_channel_id.$": "$.slack_channel_id"
    }
  },
  "ResultPath": "$.build_result",
  "End": true
}
```

- [ ] Update the `NotifyUser` Lambda stub from Phase 4's ASL — it is now a no-op. Replace it with a Pass state or remove it:

```json
"NotifyUser": {
  "Type": "Pass",
  "Comment": "Notification handled by BuildTrigger Lambda directly",
  "End": true
}
```

- [ ] Deploy:

```bash
cd infra
npx cdk deploy MicrositeAgentStack
# Expected:
# MicrositeAgentStack: deploying...
# ✅  MicrositeAgentStack (no changes to existing resources — only additions)
# MicrositeAgentStack: deployment complete ✅
```

- [ ] Verify Lambda deployed:

```bash
aws lambda get-function \
  --function-name microsite-build-trigger \
  --query 'Configuration.{LastModified:LastModified,State:State,Timeout:Timeout}'
# Expected:
# {
#   "LastModified": "<timestamp within last 5 minutes>",
#   "State": "Active",
#   "Timeout": 840
# }
```

---

## Task 14 — Full end-to-end test

This is the integration milestone for the entire pipeline. Complete a real Slack conversation from scratch and confirm a staging URL is delivered.

### 14a. Prerequisites check

```bash
# Confirm all 9 pipeline Lambdas are deployed and active
for fn in \
  microsite-webhook-handler \
  microsite-sfn-trigger \
  microsite-intelligence \
  microsite-team-resolution \
  microsite-hero-image \
  microsite-executive-quote \
  microsite-customer-quote \
  microsite-case-studies \
  microsite-copy-generation \
  microsite-image-selection \
  microsite-logo-compositing \
  microsite-build-trigger; do
  STATE=$(aws lambda get-function --function-name $fn --query 'Configuration.State' --output text 2>&1)
  echo "$fn: $STATE"
done
# Expected: all return "Active"

# Confirm Secrets Manager secrets exist
for secret in microsite/samsara-build-api microsite/airtable microsite/slack microsite/anthropic microsite/samsaragpt; do
  aws secretsmanager describe-secret --secret-id $secret --query 'Name' --output text
done
# Expected: all 5 secret names printed without error

# Confirm Airtable requests table exists and is writable
# (manual check via Airtable UI or API explorer)
```

### 14b. Exact Slack conversation transcript

Open a Slack DM with the Samsara Microsite Bot. Send messages in this exact sequence:

```
User: new site
Bot:  Ready to build your microsite. What's the account name?

User: CHS Transportation and Logistics
Bot:  Got it. Please upload the Account Plan PDF.

User: [uploads CHS-account-plan.pdf]
Bot:  Thanks. Now upload the company logo as a PNG.

User: [uploads CHS-logo.png]
Bot:  Any special notes or focus areas for this site? (or type "skip")

User: Focus on trailer utilization and detention analytics
Bot:  Perfect. Building your microsite for CHS Transportation and Logistics...
      I'll keep you updated as each step completes.

Bot:  ✅ Company research complete
Bot:  ✅ Account plan analyzed
Bot:  ✅ Team and exec sponsor identified
Bot:  ✅ Logo composited and uploaded
Bot:  ✅ Hero image selected (Transportation & Logistics)
Bot:  ✅ Customer quote selected (Field Services / COR Fleet / US)
Bot:  ✅ 3 case studies selected
Bot:  ✅ Copy generated for all 9 sections
Bot:  ✅ 12 images selected (no duplicates)
Bot:  ✅ Site submitted to Contentful

Bot:  🎉 Your microsite is ready!
      👉 https://staging.samsara.com/microsites/chs-transportation

      Built in 4m 32s · 9 sections · 0 manual steps required
```

### 14c. Verify Step Functions execution succeeded end-to-end

```bash
# Find the most recent execution for the test job
EXEC_ARN=$(aws stepfunctions list-executions \
  --state-machine-arn $(aws stepfunctions list-state-machines \
    --query "stateMachines[?name=='MicrositeAgentStateMachine'].stateMachineArn" \
    --output text) \
  --status-filter SUCCEEDED \
  --query 'executions[0].executionArn' \
  --output text)

aws stepfunctions describe-execution \
  --execution-arn $EXEC_ARN \
  --query '{status:status,startDate:startDate,stopDate:stopDate}'
# Expected:
# {
#   "status": "SUCCEEDED",
#   "startDate": "<timestamp>",
#   "stopDate": "<timestamp within 10 minutes of startDate>"
# }
```

### 14d. Verify DynamoDB session state at each pipeline stage

```bash
# Replace with your actual Slack user ID and job_id from CloudWatch logs
SLACK_USER_ID="U051G3MHCQ3"
JOB_ID="<job-id-from-cloudwatch>"

aws dynamodb get-item \
  --table-name microsite-sessions \
  --key "{\"pk\":{\"S\":\"USER#${SLACK_USER_ID}\"},\"sk\":{\"S\":\"SESSION#${JOB_ID}\"}}" \
  --query 'Item.{
    status:status.S,
    hero_image:hero_image_contentful_id.S,
    logo_asset:logo_asset_id.S,
    exec_quote:exec_quote_text.S,
    customer_quote:customer_quote_contentful_id.S,
    case_studies_count:case_studies.L[0],
    build_job_id:build_job_id.S
  }'
# Expected:
# {
#   "status": "completed",
#   "hero_image": "<non-empty contentful ID>",
#   "logo_asset": "<non-empty contentful ID>",
#   "exec_quote": "<non-empty quote text>",
#   "customer_quote": "<non-empty contentful ID>",
#   "case_studies_count": "<first case study object>",
#   "build_job_id": "<non-empty build job ID>"
# }
```

### 14e. Verify generated_sections in DynamoDB

```bash
aws dynamodb get-item \
  --table-name microsite-sessions \
  --key "{\"pk\":{\"S\":\"USER#${SLACK_USER_ID}\"},\"sk\":{\"S\":\"SESSION#${JOB_ID}\"}}" \
  --query 'Item.generated_sections.L | length(@)'
# Expected: 9
```

### 14f. Verify section_images has 12 unique entries

```bash
# Retrieve section_images and check for uniqueness in a Node.js one-liner
node -e "
const { DynamoDBClient, GetItemCommand } = require('@aws-sdk/client-dynamodb');
const { unmarshall } = require('@aws-sdk/util-dynamodb');

async function check() {
  const client = new DynamoDBClient({});
  const res = await client.send(new GetItemCommand({
    TableName: 'microsite-sessions',
    Key: {
      pk: { S: 'USER#${SLACK_USER_ID}' },
      sk: { S: 'SESSION#${JOB_ID}' }
    }
  }));
  const session = unmarshall(res.Item);
  const imgs = [
    ...session.section_images.features,
    ...session.section_images.change_mgmt,
    ...session.section_images.ops_efficiency
  ];
  console.log('Total image slots:', imgs.length);
  console.log('Unique images:', new Set(imgs).size);
  if (new Set(imgs).size !== imgs.length) {
    console.error('DUPLICATE IMAGES FOUND:', imgs.filter((id, i) => imgs.indexOf(id) !== i));
    process.exit(1);
  }
  console.log('✅ No duplicate images');
}
check().catch(err => { console.error(err); process.exit(1); });
"
# Expected:
# Total image slots: 12
# Unique images: 12
# ✅ No duplicate images
```

### 14g. Open the staging URL in a browser and verify visually

```bash
# Confirm the URL is reachable (non-4xx)
curl -s -o /dev/null -w "%{http_code}" https://staging.samsara.com/microsites/chs-transportation
# Expected: 200
```

Manual visual checks on the staging microsite:
- [ ] Hero section shows CHS logo co-branded with Samsara wordmark
- [ ] Account-specific tagline is present (not a generic placeholder)
- [ ] 3 case studies are visible with logos and metrics
- [ ] Customer quote section has the selected quote logo image
- [ ] All 9 sections are populated; Innovation section renders without a content error
- [ ] Language matches expected locale (English for `en-US`)

---

## Task 15 — Verify Airtable `requests` table has new record

- [ ] Open the Airtable `requests` table in the Airtable UI (or query via API):

```bash
# Query via Airtable API — replace TABLE_ID and BASE_ID with actual values from Secrets Manager
BASE_ID=$(aws secretsmanager get-secret-value --secret-id microsite/airtable \
  --query 'SecretString' --output text | jq -r '.base_id')

curl -s "https://api.airtable.com/v0/${BASE_ID}/requests?sort[0][field]=created_at&sort[0][direction]=desc&maxRecords=1" \
  -H "Authorization: Bearer $(aws secretsmanager get-secret-value --secret-id microsite/airtable \
    --query 'SecretString' --output text | jq -r '.api_key')" \
  | jq '.records[0].fields'
# Expected output (approximate):
# {
#   "account_name": "CHS Transportation and Logistics",
#   "requester_slack_id": "U051G3MHCQ3",
#   "status": "completed",
#   "staging_url": "https://staging.samsara.com/microsites/chs-transportation",
#   "created_at": "<ISO timestamp>",
#   "completed_at": "<ISO timestamp within 10 minutes of created_at>"
# }
```

---

## Task 16 — Verify DynamoDB session `status: completed`

```bash
aws dynamodb get-item \
  --table-name microsite-sessions \
  --key "{\"pk\":{\"S\":\"USER#${SLACK_USER_ID}\"},\"sk\":{\"S\":\"SESSION#${JOB_ID}\"}}" \
  --query 'Item.status.S'
# Expected: "completed"
```

- [ ] Confirm the session TTL has not been reset (should still be the original 24h from session creation, not extended):

```bash
aws dynamodb get-item \
  --table-name microsite-sessions \
  --key "{\"pk\":{\"S\":\"USER#${SLACK_USER_ID}\"},\"sk\":{\"S\":\"SESSION#${JOB_ID}\"}}" \
  --query 'Item.ttl.N'
# Expected: a Unix timestamp approximately 24h after the session was created
```

---

## Task 17 — Commit

- [ ] Stage all new files:

```bash
git add \
  packages/lambdas/pipeline/build-trigger/src/index.ts \
  packages/lambdas/pipeline/build-trigger/src/payload-assembler.ts \
  packages/lambdas/pipeline/build-trigger/src/build-api-client.ts \
  packages/lambdas/pipeline/build-trigger/src/audit-writer.ts \
  packages/lambdas/pipeline/build-trigger/tests/payload-assembler.test.ts \
  packages/lambdas/pipeline/build-trigger/tests/build-api-client.test.ts \
  packages/lambdas/pipeline/build-trigger/tests/audit-writer.test.ts \
  packages/lambdas/pipeline/build-trigger/tests/index.test.ts \
  infra/lib/microsite-stack.ts \
  infra/lib/state-machine.ts
```

- [ ] Commit:

```bash
git commit -m "feat(phase-9): JSON assembly, build trigger, and full pipeline integration

- payload-assembler.ts: assembles complete 9-section JSON from DynamoDB session;
  Hero/CustomerQuote use 'content' image wrapper, Features/ChangeMgmt/OpsEff use
  'media' wrapper, Team/CaseStudies/Personas pass content verbatim, Innovation
  always sends content: {} per API contract
- build-api-client.ts: POSTs to growth-api with idempotency guard (skips re-POST
  if build_job_id already in session), writes job_id to DynamoDB before polling,
  polls every 15s up to 10 minutes (40 polls), handles complete/failed/timeout
- audit-writer.ts: writes completed/failed/timeout record to Airtable requests table
- index.ts: orchestrates full flow, computes build time, sends completion or error
  message to Slack DM, marks session completed in DynamoDB
- Full e2e verified: Slack conversation → staging URL delivered in under 5 minutes"
```

---

## Definition of Done

Phase 9 is complete when all of the following are true:

- [ ] All 4 unit/integration test suites pass with 0 failures (`payload-assembler`, `build-api-client`, `audit-writer`, `index`)
- [ ] TypeScript compiles cleanly with no errors in `packages/lambdas/pipeline/build-trigger`
- [ ] CDK deploy succeeds; `microsite-build-trigger` Lambda visible in AWS Console with `State: Active`
- [ ] Full Slack conversation from "new site" to staging URL completed with no manual intervention
- [ ] Staging URL is reachable (HTTP 200) and visually correct (all 9 sections populated)
- [ ] DynamoDB session `status: completed` after pipeline finishes
- [ ] Airtable `requests` table has a new record with `status: "completed"` and the staging URL
- [ ] Idempotency verified: triggering the Lambda twice for the same `job_id` does not create a second build job
- [ ] Build time displayed correctly in the Slack completion message
- [ ] No secrets in source code — all credentials via Secrets Manager

---

## Key design decisions

| Decision | Rationale |
|---|---|
| `content` vs `media` image wrapper | Hero and Customer Quote reference Contentful entry assets (`content`); Features, Change Management, Operational Efficiency reference Contentful media assets (`media`). Innovation, Team, Case Studies, and Personas have no image_ids injected by the assembler — content is either empty or pre-assembled. |
| Write `build_job_id` to DynamoDB BEFORE polling | If the Lambda times out or crashes mid-poll, the next invocation reads the existing `build_job_id` and resumes polling rather than submitting a duplicate build. |
| Idempotency guard at read time (not distributed lock) | The Lambda checks for an existing `build_job_id` on each invocation. This avoids the need for a conditional write or distributed lock — DynamoDB reads are cheap and the POST is the expensive operation to guard. |
| Build API polling inside the Lambda (not Step Functions Wait state) | The Lambda's 14-minute timeout covers the full 10-minute polling window. Using a Step Functions Wait state would require a separate callback Lambda and more complex ASL; the single-Lambda approach is simpler given the known 10-minute upper bound. |
| Audit write AFTER Slack notify | If Airtable is temporarily unavailable, the user still receives their staging URL. The audit write failure is logged but does not affect the user experience. |
| `NotifyUser` Lambda replaced with a Pass state | The original Phase 4 plan included a separate `NotifyUser` Lambda; build-trigger handles notification directly and has all the context needed (staging URL, build time, account name). Removing the extra hop reduces latency and code surface area. |
| Build time computed from Lambda invocation start | `Date.now()` at the start of the handler captures the full pipeline time from invocation to completion, including assembly and Secrets Manager lookups. This slightly overestimates build time relative to the POST submission, but gives the user the most honest end-to-end duration. |
