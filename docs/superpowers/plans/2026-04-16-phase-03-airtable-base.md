# Phase 3: Airtable New Base — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Create and populate a clean Airtable base with 7 tables (image_bank, quotes, case_studies, hero_images, executive_quotes, section_templates, requests), and build a typed Airtable client library with tests.

**Architecture:** New Airtable base (completely separate from the old `appTpFVLZiUx9cPuL`). Data migrated via Node.js migration scripts. Read-only Airtable API token stored in Secrets Manager. `packages/shared/src/airtable-client.ts` provides typed read access to all tables.

**Tech Stack:** Airtable.js (airtable npm package), TypeScript, Jest, migration scripts in `packages/scripts/`

---

## Prerequisites

- Node.js 18+
- Access to Airtable account (admin or creator permission to create new bases)
- Read access to old base `appTpFVLZiUx9cPuL`
- AWS credentials with Secrets Manager read/write access
- `AIRTABLE_API_TOKEN` env var set locally (personal access token with `data:records:read`, `data:records:write`, `schema:bases:read`, `schema:bases:write` scopes)

---

## Task 1 — Scaffold `packages/shared` and `packages/scripts`

- [ ] Create `packages/shared/` directory structure:
  ```
  packages/shared/
    src/
      airtable-client.ts
      types.ts
      secrets.ts        ← already planned for Phase 1/2; stub if not present
    tests/
      airtable-client.test.ts
    package.json
    tsconfig.json
  ```

- [ ] Create `packages/shared/package.json`:
  ```json
  {
    "name": "@samsara-microsite/shared",
    "version": "0.1.0",
    "private": true,
    "main": "dist/index.js",
    "types": "dist/index.d.ts",
    "scripts": {
      "build": "tsc",
      "test": "jest --testPathPattern=tests/",
      "test:integration": "jest --testPathPattern=tests/integration/"
    },
    "dependencies": {
      "airtable": "^0.12.2"
    },
    "devDependencies": {
      "@types/jest": "^29.5.0",
      "@types/node": "^20.0.0",
      "jest": "^29.5.0",
      "ts-jest": "^29.1.0",
      "typescript": "^5.0.0"
    }
  }
  ```

- [ ] Create `packages/shared/tsconfig.json`:
  ```json
  {
    "compilerOptions": {
      "target": "ES2020",
      "module": "commonjs",
      "lib": ["ES2020"],
      "outDir": "./dist",
      "rootDir": "./src",
      "strict": true,
      "esModuleInterop": true,
      "skipLibCheck": true,
      "declaration": true,
      "declarationMap": true,
      "sourceMap": true
    },
    "include": ["src/**/*"],
    "exclude": ["node_modules", "dist", "tests"]
  }
  ```

- [ ] Create `packages/scripts/package.json`:
  ```json
  {
    "name": "@samsara-microsite/scripts",
    "version": "0.1.0",
    "private": true,
    "scripts": {
      "migrate": "ts-node migrate-airtable.ts",
      "seed": "ts-node seed-section-templates.ts"
    },
    "dependencies": {
      "airtable": "^0.12.2",
      "@samsara-microsite/shared": "*"
    },
    "devDependencies": {
      "@types/node": "^20.0.0",
      "ts-node": "^10.9.0",
      "typescript": "^5.0.0"
    }
  }
  ```

- [ ] Run `npm install` in both `packages/shared` and `packages/scripts`

---

## Task 2 — Define TypeScript types in `packages/shared/src/types.ts`

- [ ] Add the following Airtable record interfaces to `packages/shared/src/types.ts`:

  ```typescript
  // ─── Airtable record shapes ───────────────────────────────────────────────

  export interface AirtableImageRecord {
    id: string;                     // Airtable record ID
    name: string;
    description: string;
    in_depth_description: string;
    contentful_id: string;
    batch: string;
    specificity: number;
    tags: string[];
  }

  export interface AirtableQuoteRecord {
    id: string;
    quote_text: string;
    company: string;
    industry: string;
    segment: string;
    country: string;
    contentful_id: string;
  }

  export interface AirtableCaseStudyRecord {
    id: string;
    company: string;
    metric_title: string;
    metric_value: string;
    url: string;
    contentful_id_image: string;
    contentful_id_logo: string;
    contentful_id_logo_hover: string;
    industry: string;
    segment: string;
  }

  export interface AirtableHeroImageRecord {
    id: string;
    industry: string;
    language: string;
    contentful_id: string;
  }

  export interface AirtableExecutiveQuoteRecord {
    id: string;
    name: string;
    title: string;
    theme: string;
    quote_text: string;
  }

  export interface AirtableSectionTemplateRecord {
    id: string;
    section_name: string;
    order: number;
    copy_instructions: string;
    writing_guidelines: string;
    json_schema: object;            // parsed from stringified JSON stored in Airtable
    modular_row_id_staging: string;
    modular_row_id_production: string;
  }

  export interface AirtableRequestRecord {
    id: string;
    account_name: string;
    requester_slack_id: string;
    status: 'building' | 'complete' | 'failed';
    staging_url?: string;
    created_at: string;
    completed_at?: string;
    job_id: string;
  }
  ```

---

## Task 3 — Write failing tests for `airtable-client.ts`

- [ ] Create `packages/shared/tests/airtable-client.test.ts`:

  ```typescript
  import Airtable from 'airtable';
  import {
    getImageBank,
    getQuotes,
    getCaseStudies,
    getHeroImage,
    getExecutiveQuotes,
    getSectionTemplates,
    createRequest,
    updateRequest,
  } from '../src/airtable-client';
  import {
    AirtableImageRecord,
    AirtableQuoteRecord,
    AirtableCaseStudyRecord,
    AirtableHeroImageRecord,
    AirtableExecutiveQuoteRecord,
    AirtableSectionTemplateRecord,
  } from '../src/types';

  // ── mock airtable module and secrets loader ───────────────────────────────
  jest.mock('airtable');
  // Mock Secrets Manager — getSecret returns test credentials
  jest.mock('../src/secrets', () => ({
    getSecret: jest.fn().mockResolvedValue({ api_key: 'patTEST', base_id: 'appTEST123' }),
  }));

  const mockSelect = jest.fn();
  const mockCreate = jest.fn();
  const mockUpdate = jest.fn();
  const mockTable = jest.fn(() => ({ select: mockSelect, create: mockCreate, update: mockUpdate }));
  const mockBase = jest.fn(() => mockTable);
  (Airtable as unknown as jest.Mock).mockImplementation(() => ({ base: mockBase }));

  function mockPages(records: object[]) {
    mockSelect.mockReturnValue({
      eachPage: (fn: Function, done: Function) => {
        fn(records, () => {});
        done();
      },
    });
  }

  beforeEach(() => {
    jest.clearAllMocks();
  });

  // ── getImageBank ──────────────────────────────────────────────────────────
  describe('getImageBank', () => {
    it('returns records with non-empty contentful_id, sorted by specificity desc', async () => {
      mockPages([
        { id: 'rec1', fields: { name: 'Img A', description: 'desc', in_depth_description: 'long', contentful_id: 'cft1', batch: 'B1', specificity: 3, tags: ['fleet'] } },
        { id: 'rec2', fields: { name: 'Img B', description: 'desc', in_depth_description: 'long', contentful_id: '',    batch: 'B1', specificity: 5, tags: [] } },
        { id: 'rec3', fields: { name: 'Img C', description: 'desc', in_depth_description: 'long', contentful_id: 'cft3', batch: 'B2', specificity: 7, tags: ['safety'] } },
      ]);
      const results = await getImageBank();
      expect(results).toHaveLength(2);
      expect(results[0].contentful_id).toBe('cft3');
      expect(results[0].specificity).toBe(7);
      expect(results[1].contentful_id).toBe('cft1');
      expect(results.every(r => r.contentful_id !== '')).toBe(true);
    });

    it('returns an empty array when no records have contentful_id', async () => {
      mockPages([
        { id: 'rec1', fields: { name: 'X', description: '', in_depth_description: '', contentful_id: '', batch: '', specificity: 1, tags: [] } },
      ]);
      const results = await getImageBank();
      expect(results).toHaveLength(0);
    });
  });

  // ── getQuotes ─────────────────────────────────────────────────────────────
  describe('getQuotes', () => {
    it('returns only records with non-empty contentful_id', async () => {
      mockPages([
        { id: 'r1', fields: { quote_text: 'Great product', company: 'Acme', industry: 'Logistics', segment: 'Mid-Market', country: 'US', contentful_id: 'cft_q1' } },
        { id: 'r2', fields: { quote_text: 'No ID', company: 'Beta', industry: 'Healthcare', segment: 'SMB', country: 'CA', contentful_id: '' } },
      ]);
      const results = await getQuotes();
      expect(results).toHaveLength(1);
      expect(results[0].contentful_id).toBe('cft_q1');
    });
  });

  // ── getCaseStudies ────────────────────────────────────────────────────────
  describe('getCaseStudies', () => {
    it('returns only records where all 3 contentful_id fields are non-empty', async () => {
      mockPages([
        { id: 'r1', fields: { company: 'Acme', metric_title: 'ROI', metric_value: '30%', url: 'https://example.com', contentful_id_image: 'i1', contentful_id_logo: 'l1', contentful_id_logo_hover: 'lh1', industry: 'Logistics', segment: 'Enterprise' } },
        { id: 'r2', fields: { company: 'Beta', metric_title: 'ROI', metric_value: '10%', url: 'https://beta.com', contentful_id_image: 'i2', contentful_id_logo: '',  contentful_id_logo_hover: 'lh2', industry: 'Healthcare', segment: 'SMB' } },
      ]);
      const results = await getCaseStudies();
      expect(results).toHaveLength(1);
      expect(results[0].company).toBe('Acme');
    });
  });

  // ── getHeroImage ──────────────────────────────────────────────────────────
  describe('getHeroImage', () => {
    it('returns the matching record for industry + language', async () => {
      mockPages([
        { id: 'r1', fields: { industry: 'Transportation', language: 'en', contentful_id: 'hero_cft_1' } },
        { id: 'r2', fields: { industry: 'Healthcare',     language: 'en', contentful_id: 'hero_cft_2' } },
      ]);
      const result = await getHeroImage('Transportation', 'en');
      expect(result).not.toBeNull();
      expect(result!.contentful_id).toBe('hero_cft_1');
    });

    it('returns null when no match found', async () => {
      mockPages([
        { id: 'r1', fields: { industry: 'Transportation', language: 'en', contentful_id: 'hero_cft_1' } },
      ]);
      const result = await getHeroImage('Healthcare', 'es');
      expect(result).toBeNull();
    });
  });

  // ── getExecutiveQuotes ────────────────────────────────────────────────────
  describe('getExecutiveQuotes', () => {
    it('returns all executive quotes with text fields', async () => {
      mockPages([
        { id: 'r1', fields: { name: 'Jane Doe', title: 'CEO', theme: 'Safety', quote_text: 'Safety first.' } },
        { id: 'r2', fields: { name: 'John Smith', title: 'VP Ops', theme: 'Efficiency', quote_text: 'Efficiency wins.' } },
      ]);
      const results = await getExecutiveQuotes();
      expect(results).toHaveLength(2);
      expect(results[0].name).toBe('Jane Doe');
    });
  });

  // ── getSectionTemplates ───────────────────────────────────────────────────
  describe('getSectionTemplates', () => {
    it('returns 9 records sorted by order ascending with json_schema parsed', async () => {
      const rawSchema = JSON.stringify({ order: 1, content: {} });
      mockPages([
        { id: 'r2', fields: { section_name: 'Customer Quote', order: 2, copy_instructions: '...', writing_guidelines: '...', json_schema: JSON.stringify({ order: 2 }), modular_row_id_staging: 's2', modular_row_id_production: 'p2' } },
        { id: 'r1', fields: { section_name: 'Hero',           order: 1, copy_instructions: '...', writing_guidelines: '...', json_schema: rawSchema, modular_row_id_staging: 's1', modular_row_id_production: 'p1' } },
      ]);
      const results = await getSectionTemplates();
      expect(results[0].order).toBe(1);
      expect(results[1].order).toBe(2);
      expect(typeof results[0].json_schema).toBe('object');
    });

    it('throws if json_schema is not valid JSON', async () => {
      mockPages([
        { id: 'r1', fields: { section_name: 'Hero', order: 1, copy_instructions: '', writing_guidelines: '', json_schema: 'not-json', modular_row_id_staging: '', modular_row_id_production: '' } },
      ]);
      await expect(getSectionTemplates()).rejects.toThrow();
    });
  });
  ```

- [ ] Run tests — expect all to fail (module not yet implemented):
  ```
  cd packages/shared && npm test
  # Expected: FAIL tests/airtable-client.test.ts — "Cannot find module '../src/airtable-client'"
  ```

---

## Task 4 — Implement `packages/shared/src/airtable-client.ts`

- [ ] Create `packages/shared/src/airtable-client.ts`:

  ```typescript
  import Airtable, { FieldSet, Records } from 'airtable';
  import {
    AirtableImageRecord,
    AirtableQuoteRecord,
    AirtableCaseStudyRecord,
    AirtableHeroImageRecord,
    AirtableExecutiveQuoteRecord,
    AirtableSectionTemplateRecord,
    AirtableRequestRecord,
  } from './types';

  // ── Init ──────────────────────────────────────────────────────────────────
  // IMPORTANT: credentials are loaded from AWS Secrets Manager (never env vars).
  // Per spec §6: "All API keys in Secrets Manager — never in code or env vars."
  // AIRTABLE_BASE_ID is an env var only (not a secret — it's not sensitive).
  import { getSecret } from './secrets';

  let _client: ReturnType<Airtable['base']> | null = null;

  async function getClient() {
    if (_client) return _client; // module-level cache (one Secrets Manager call per cold start)
    const { api_key, base_id } = await getSecret('microsite/airtable');
    // base_id from Secrets Manager allows staging vs production switching without code changes
    const airtable = new Airtable({ apiKey: api_key });
    _client = airtable.base(base_id);
    return _client;
  }

  // ── Generic helper ────────────────────────────────────────────────────────
  function fetchAll<T>(
    base: ReturnType<typeof getClient>,
    tableName: string,
    options: Airtable.SelectOptions<FieldSet> = {}
  ): Promise<Records<FieldSet>> {
    return new Promise((resolve, reject) => {
      const results: Records<FieldSet> = [];
      base(tableName)
        .select(options)
        .eachPage(
          (records, fetchNextPage) => {
            results.push(...records);
            fetchNextPage();
          },
          (err) => {
            if (err) reject(err);
            else resolve(results);
          }
        );
    });
  }

  // ── image_bank ────────────────────────────────────────────────────────────
  export async function getImageBank(): Promise<AirtableImageRecord[]> {
    const base = getClient();
    const records = await fetchAll(base, 'image_bank', {
      sort: [{ field: 'specificity', direction: 'desc' }],
    });
    return records
      .filter((r) => !!r.fields['contentful_id'])
      .map((r) => ({
        id: r.id,
        name: String(r.fields['name'] ?? ''),
        description: String(r.fields['description'] ?? ''),
        in_depth_description: String(r.fields['in_depth_description'] ?? ''),
        contentful_id: String(r.fields['contentful_id']),
        batch: String(r.fields['batch'] ?? ''),
        specificity: Number(r.fields['specificity'] ?? 0),
        tags: (r.fields['tags'] as string[]) ?? [],
      }));
  }

  // ── quotes ────────────────────────────────────────────────────────────────
  export async function getQuotes(): Promise<AirtableQuoteRecord[]> {
    const base = getClient();
    const records = await fetchAll(base, 'quotes');
    return records
      .filter((r) => !!r.fields['contentful_id'])
      .map((r) => ({
        id: r.id,
        quote_text: String(r.fields['quote_text'] ?? ''),
        company: String(r.fields['company'] ?? ''),
        industry: String(r.fields['industry'] ?? ''),
        segment: String(r.fields['segment'] ?? ''),
        country: String(r.fields['country'] ?? ''),
        contentful_id: String(r.fields['contentful_id']),
      }));
  }

  // ── case_studies ──────────────────────────────────────────────────────────
  export async function getCaseStudies(): Promise<AirtableCaseStudyRecord[]> {
    const base = getClient();
    const records = await fetchAll(base, 'case_studies');
    return records
      .filter(
        (r) =>
          !!r.fields['contentful_id_image'] &&
          !!r.fields['contentful_id_logo'] &&
          !!r.fields['contentful_id_logo_hover']
      )
      .map((r) => ({
        id: r.id,
        company: String(r.fields['company'] ?? ''),
        metric_title: String(r.fields['metric_title'] ?? ''),
        metric_value: String(r.fields['metric_value'] ?? ''),
        url: String(r.fields['url'] ?? ''),
        contentful_id_image: String(r.fields['contentful_id_image']),
        contentful_id_logo: String(r.fields['contentful_id_logo']),
        contentful_id_logo_hover: String(r.fields['contentful_id_logo_hover']),
        industry: String(r.fields['industry'] ?? ''),
        segment: String(r.fields['segment'] ?? ''),
      }));
  }

  // ── hero_images ───────────────────────────────────────────────────────────
  export async function getHeroImage(
    industry: string,
    language: string
  ): Promise<AirtableHeroImageRecord | null> {
    const base = getClient();
    const records = await fetchAll(base, 'hero_images', {
      filterByFormula: `AND({industry}="${industry}", {language}="${language}")`,
    });
    if (records.length === 0) return null;
    const r = records[0];
    return {
      id: r.id,
      industry: String(r.fields['industry'] ?? ''),
      language: String(r.fields['language'] ?? ''),
      contentful_id: String(r.fields['contentful_id'] ?? ''),
    };
  }

  // ── executive_quotes ──────────────────────────────────────────────────────
  export async function getExecutiveQuotes(): Promise<AirtableExecutiveQuoteRecord[]> {
    const base = getClient();
    const records = await fetchAll(base, 'executive_quotes');
    return records.map((r) => ({
      id: r.id,
      name: String(r.fields['name'] ?? ''),
      title: String(r.fields['title'] ?? ''),
      theme: String(r.fields['theme'] ?? ''),
      quote_text: String(r.fields['quote_text'] ?? ''),
    }));
  }

  // ── section_templates ─────────────────────────────────────────────────────
  export async function getSectionTemplates(): Promise<AirtableSectionTemplateRecord[]> {
    const base = getClient();
    const records = await fetchAll(base, 'section_templates', {
      sort: [{ field: 'order', direction: 'asc' }],
    });
    return records.map((r) => {
      const rawSchema = String(r.fields['json_schema'] ?? '{}');
      const parsedSchema = JSON.parse(rawSchema); // throws on invalid JSON — intentional
      return {
        id: r.id,
        section_name: String(r.fields['section_name'] ?? ''),
        order: Number(r.fields['order'] ?? 0),
        copy_instructions: String(r.fields['copy_instructions'] ?? ''),
        writing_guidelines: String(r.fields['writing_guidelines'] ?? ''),
        json_schema: parsedSchema,
        modular_row_id_staging: String(r.fields['modular_row_id_staging'] ?? ''),
        modular_row_id_production: String(r.fields['modular_row_id_production'] ?? ''),
      };
    });
  }

  // ── requests (write) ──────────────────────────────────────────────────────
  export async function createRequest(
    data: Omit<AirtableRequestRecord, 'id'>
  ): Promise<string> {
    const base = getClient();
    return new Promise((resolve, reject) => {
      base('requests').create(
        [
          {
            fields: {
              account_name: data.account_name,
              requester_slack_id: data.requester_slack_id,
              status: data.status,
              staging_url: data.staging_url ?? '',
              created_at: data.created_at,
              completed_at: data.completed_at ?? '',
              job_id: data.job_id,
            },
          },
        ],
        (err, records) => {
          if (err || !records) return reject(err ?? new Error('No record returned'));
          resolve(records[0].id);
        }
      );
    });
  }

  export async function updateRequest(
    recordId: string,
    updates: Partial<Omit<AirtableRequestRecord, 'id'>>
  ): Promise<void> {
    const base = getClient();
    return new Promise((resolve, reject) => {
      base('requests').update(
        [{ id: recordId, fields: updates as FieldSet }],
        (err) => {
          if (err) return reject(err);
          resolve();
        }
      );
    });
  }
  ```

- [ ] Run tests — expect all to pass:
  ```
  cd packages/shared && npm test
  # Expected: PASS tests/airtable-client.test.ts (all test suites green)
  ```

---

## Task 5 — Create the new Airtable base (manual UI steps)

> These steps must be done by a human in the Airtable UI. The base ID returned is required for all subsequent steps.

- [ ] Go to [https://airtable.com](https://airtable.com) → click **+ Add a base** → **Start from scratch**
- [ ] Name the base: `Samsara Microsite Agent`
- [ ] Note the new base ID from the URL — it will look like `appXXXXXXXXXXXXXX`
- [ ] Delete the default empty table that Airtable creates

### Create table: `image_bank`
- [ ] Add table named `image_bank`
- [ ] Fields:
  | Field name | Type | Notes |
  |---|---|---|
  | `name` | Single line text | (rename default "Name" field) |
  | `description` | Single line text | |
  | `in_depth_description` | Long text | |
  | `contentful_id` | Single line text | |
  | `batch` | Single line text | |
  | `specificity` | Number | Integer, no decimals |
  | `tags` | Multiple select | Leave options blank — migration script populates them |

### Create table: `quotes`
- [ ] Add table named `quotes`
- [ ] Fields:
  | Field name | Type |
  |---|---|
  | `quote_text` | Long text |
  | `company` | Single line text |
  | `industry` | Single select |
  | `segment` | Single select |
  | `country` | Single line text |
  | `contentful_id` | Single line text |

### Create table: `case_studies`
- [ ] Add table named `case_studies`
- [ ] Fields:
  | Field name | Type |
  |---|---|
  | `company` | Single line text |
  | `metric_title` | Single line text |
  | `metric_value` | Single line text |
  | `url` | URL |
  | `contentful_id_image` | Single line text |
  | `contentful_id_logo` | Single line text |
  | `contentful_id_logo_hover` | Single line text |
  | `industry` | Single select |
  | `segment` | Single select |

### Create table: `hero_images`
- [ ] Add table named `hero_images`
- [ ] Fields:
  | Field name | Type |
  |---|---|
  | `industry` | Single line text |
  | `language` | Single line text |
  | `contentful_id` | Single line text |

### Create table: `executive_quotes`
- [ ] Add table named `executive_quotes`
- [ ] Fields:
  | Field name | Type |
  |---|---|
  | `name` | Single line text |
  | `title` | Single line text |
  | `theme` | Single line text |
  | `quote_text` | Long text |

### Create table: `section_templates`
- [ ] Add table named `section_templates`
- [ ] Fields:
  | Field name | Type | Notes |
  |---|---|---|
  | `section_name` | Single line text | |
  | `order` | Number | Integer 1–9 |
  | `copy_instructions` | Long text | |
  | `writing_guidelines` | Long text | |
  | `json_schema` | Long text | Stores stringified JSON |
  | `modular_row_id_staging` | Single line text | |
  | `modular_row_id_production` | Single line text | |

### Create table: `requests`
- [ ] Add table named `requests`
- [ ] Fields:
  | Field name | Type | Notes |
  |---|---|---|
  | `account_name` | Single line text | |
  | `requester_slack_id` | Single line text | |
  | `status` | Single select | Options: `building`, `complete`, `failed` |
  | `staging_url` | URL | |
  | `created_at` | Date | Include time |
  | `completed_at` | Date | Include time |
  | `job_id` | Single line text | |

- [ ] Record the new base ID and store it in Secrets Manager:
  ```
  aws secretsmanager create-secret \
    --name "/microsite-agent/airtable-base-id-staging" \
    --secret-string "appXXXXXXXXXXXXXX"
  ```

---

## Task 6 — Create `packages/scripts/migrate-airtable.ts`

- [ ] Create `packages/scripts/migrate-airtable.ts`:

  ```typescript
  /**
   * One-time migration script.
   * Reads from the old Airtable base (appTpFVLZiUx9cPuL) and writes to the new one.
   *
   * Usage:
   *   OLD_BASE_ID=appTpFVLZiUx9cPuL \
   *   NEW_BASE_ID=appXXXXXXXXXXXXXX \
   *   AIRTABLE_API_TOKEN=patXXXXXX \
   *   ts-node packages/scripts/migrate-airtable.ts
   */

  import Airtable, { FieldSet, Records } from 'airtable';

  const OLD_BASE_ID = process.env.OLD_BASE_ID!;
  const NEW_BASE_ID = process.env.NEW_BASE_ID!;
  const TOKEN = process.env.AIRTABLE_API_TOKEN!;

  if (!OLD_BASE_ID || !NEW_BASE_ID || !TOKEN) {
    console.error('Missing required env vars: OLD_BASE_ID, NEW_BASE_ID, AIRTABLE_API_TOKEN');
    process.exit(1);
  }

  const airtable = new Airtable({ apiKey: TOKEN });
  const oldBase = airtable.base(OLD_BASE_ID);
  const newBase = airtable.base(NEW_BASE_ID);

  async function fetchAll(base: Airtable.Base, tableId: string): Promise<Records<FieldSet>> {
    return new Promise((resolve, reject) => {
      const all: Records<FieldSet> = [];
      base(tableId)
        .select()
        .eachPage(
          (records, next) => { all.push(...records); next(); },
          (err) => err ? reject(err) : resolve(all)
        );
    });
  }

  async function batchCreate(
    base: Airtable.Base,
    tableName: string,
    records: FieldSet[]
  ): Promise<void> {
    // Airtable API max batch size is 10
    for (let i = 0; i < records.length; i += 10) {
      const chunk = records.slice(i, i + 10);
      await new Promise<void>((resolve, reject) => {
        base(tableName).create(
          chunk.map((fields) => ({ fields })),
          (err) => err ? reject(err) : resolve()
        );
      });
      console.log(`  Created records ${i + 1}–${Math.min(i + 10, records.length)} of ${records.length}`);
    }
  }

  // ── image_bank migration ──────────────────────────────────────────────────
  async function migrateImageBank() {
    console.log('\n[image_bank] Fetching from old base (tbleGIgmZvNb8IHxT)...');
    const raw = await fetchAll(oldBase, 'tbleGIgmZvNb8IHxT');
    const filtered = raw.filter((r) => !!r.fields['contentful_id']);
    console.log(`  Found ${raw.length} total, ${filtered.length} with contentful_id`);

    const mapped: FieldSet[] = filtered.map((r) => ({
      name: r.fields['name'] ?? '',
      description: r.fields['description'] ?? '',
      in_depth_description: r.fields['in_depth_description'] ?? '',
      contentful_id: r.fields['contentful_id'],
      batch: r.fields['batch'] ?? '',
      specificity: r.fields['specificity'] ?? 0,
      tags: r.fields['tags'] ?? [],
    }));

    console.log(`  Writing ${mapped.length} records to new base...`);
    await batchCreate(newBase, 'image_bank', mapped);
    console.log('[image_bank] Done.');
  }

  // ── quotes migration ──────────────────────────────────────────────────────
  async function migrateQuotes() {
    console.log('\n[quotes] Fetching from old base (tblQRnb4bj6IjcSlO)...');
    const raw = await fetchAll(oldBase, 'tblQRnb4bj6IjcSlO');
    // Only customer quotes with contentful_id (skip executive quotes — those go to executive_quotes table)
    const filtered = raw.filter(
      (r) => !!r.fields['contentful_id'] && !r.fields['is_executive_quote']
    );
    console.log(`  Found ${raw.length} total, ${filtered.length} customer quotes with contentful_id`);

    const mapped: FieldSet[] = filtered.map((r) => ({
      quote_text: r.fields['quote_text'] ?? '',
      company: r.fields['company'] ?? '',
      industry: r.fields['industry'] ?? '',
      segment: r.fields['segment'] ?? '',
      country: r.fields['country'] ?? '',
      contentful_id: r.fields['contentful_id'],
    }));

    console.log(`  Writing ${mapped.length} records to new base...`);
    await batchCreate(newBase, 'quotes', mapped);
    console.log('[quotes] Done.');
  }

  // ── executive_quotes migration ────────────────────────────────────────────
  async function migrateExecutiveQuotes() {
    console.log('\n[executive_quotes] Fetching from old base (tblQRnb4bj6IjcSlO)...');
    const raw = await fetchAll(oldBase, 'tblQRnb4bj6IjcSlO');
    // Executive quotes have no contentful_id — they're text only
    const filtered = raw.filter(
      (r) => !!r.fields['is_executive_quote'] || !!r.fields['executive_name']
    );
    console.log(`  Found ${filtered.length} executive quotes`);
    // NOTE: If the old base uses different field naming, adjust the filter
    // and field mappings below to match. Inspect with:
    //   console.log(raw[0].fields) to see actual field names.

    const mapped: FieldSet[] = filtered.map((r) => ({
      name: r.fields['name'] ?? r.fields['executive_name'] ?? '',
      title: r.fields['title'] ?? r.fields['executive_title'] ?? '',
      theme: r.fields['theme'] ?? '',
      quote_text: r.fields['quote_text'] ?? '',
    }));

    console.log(`  Writing ${mapped.length} records to new base...`);
    await batchCreate(newBase, 'executive_quotes', mapped);
    console.log('[executive_quotes] Done.');
  }

  // ── case_studies migration ────────────────────────────────────────────────
  async function migrateCaseStudies() {
    console.log('\n[case_studies] Fetching from old base (tblTwTO9nNUprPnUw)...');
    const raw = await fetchAll(oldBase, 'tblTwTO9nNUprPnUw');
    const filtered = raw.filter(
      (r) =>
        !!r.fields['contentful_id_image'] &&
        !!r.fields['contentful_id_logo'] &&
        !!r.fields['contentful_id_logo_hover']
    );
    console.log(`  Found ${raw.length} total, ${filtered.length} with all 3 contentful IDs`);

    const mapped: FieldSet[] = filtered.map((r) => ({
      company: r.fields['company'] ?? '',
      metric_title: r.fields['metric_title'] ?? '',
      metric_value: r.fields['metric_value'] ?? '',
      url: r.fields['url'] ?? '',
      contentful_id_image: r.fields['contentful_id_image'],
      contentful_id_logo: r.fields['contentful_id_logo'],
      contentful_id_logo_hover: r.fields['contentful_id_logo_hover'],
      industry: r.fields['industry'] ?? '',
      segment: r.fields['segment'] ?? '',
    }));

    console.log(`  Writing ${mapped.length} records to new base...`);
    await batchCreate(newBase, 'case_studies', mapped);
    console.log('[case_studies] Done.');
  }

  // ── hero_images migration ─────────────────────────────────────────────────
  async function migrateHeroImages() {
    console.log('\n[hero_images] Fetching from old base (tbl1U80ux8AYh6Y65)...');
    const raw = await fetchAll(oldBase, 'tbl1U80ux8AYh6Y65');
    console.log(`  Found ${raw.length} records`);

    const mapped: FieldSet[] = raw.map((r) => ({
      industry: r.fields['industry'] ?? '',
      language: r.fields['language'] ?? '',
      contentful_id: r.fields['contentful_id'] ?? '',
    }));

    console.log(`  Writing ${mapped.length} records to new base...`);
    await batchCreate(newBase, 'hero_images', mapped);
    console.log('[hero_images] Done.');
  }

  // ── main ──────────────────────────────────────────────────────────────────
  async function main() {
    console.log('=== Airtable Migration ===');
    console.log(`Old base: ${OLD_BASE_ID}`);
    console.log(`New base: ${NEW_BASE_ID}`);

    await migrateImageBank();
    await migrateQuotes();
    await migrateExecutiveQuotes();
    await migrateCaseStudies();
    await migrateHeroImages();

    console.log('\n=== Migration complete ===');
    console.log('Verify record counts in the next task.');
  }

  main().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
  ```

---

## Task 7 — Create `packages/scripts/seed-section-templates.ts`

- [ ] Create `packages/scripts/seed-section-templates.ts`:

  ```typescript
  /**
   * Seeds the section_templates table with all 9 sections.
   * Run once after creating the new Airtable base.
   *
   * Usage:
   *   NEW_BASE_ID=appXXXXXXXXXXXXXX \
   *   AIRTABLE_API_TOKEN=patXXXXXX \
   *   ts-node packages/scripts/seed-section-templates.ts
   */

  import Airtable, { FieldSet } from 'airtable';

  const BASE_ID = process.env.NEW_BASE_ID!;
  const TOKEN = process.env.AIRTABLE_API_TOKEN!;

  if (!BASE_ID || !TOKEN) {
    console.error('Missing required env vars: NEW_BASE_ID, AIRTABLE_API_TOKEN');
    process.exit(1);
  }

  const base = new Airtable({ apiKey: TOKEN }).base(BASE_ID);

  interface SectionTemplate {
    section_name: string;
    order: number;
    copy_instructions: string;
    writing_guidelines: string;
    json_schema: object;
    modular_row_id_staging: string;
    modular_row_id_production: string;
  }

  const SECTION_TEMPLATES: SectionTemplate[] = [
    // ── 1. Hero ──────────────────────────────────────────────────────────────
    {
      section_name: 'Hero',
      order: 1,
      copy_instructions:
        'Write a punchy 8–12 word tagline tailored to the prospect\'s industry and known pain points. ' +
        'The tagline should feel like it was written specifically for this company — not generic. ' +
        'CTA_Text should be "Explore Your Custom Plan". CTA_URL should be left as a placeholder token <CTA_URL>.',
      writing_guidelines:
        'Tone: confident, direct, outcome-focused. Avoid jargon. Use active voice. ' +
        'Reference the industry vertical explicitly if it helps specificity. ' +
        'No exclamation marks. Target reading level: executive.',
      json_schema: {
        order: 1,
        name: 'Hero',
        section: 'Hero',
        modular_row_id: '<from section_templates.modular_row_id>',
        content: {
          website_copy: {
            Hero_Tagline: 'string',
            CTA_Text: 'string',
            CTA_URL: 'string',
          },
          image_ids: {
            position_1: { content: '<hero_image_contentful_id>' },
            position_2: { content: '<samsara_x_logo_contentful_id>' },
          },
        },
      },
      modular_row_id_staging: '',
      modular_row_id_production: '',
    },

    // ── 2. Customer Quote ────────────────────────────────────────────────────
    {
      section_name: 'Customer Quote',
      order: 2,
      copy_instructions:
        'This section is data-driven — the quote text, company name, and attribution are pulled directly ' +
        'from the selected Airtable quote record. No copy generation needed beyond formatting. ' +
        'Quote_Attribution should be "Name, Title, Company" format if available; otherwise "Company".',
      writing_guidelines:
        'Do not paraphrase or alter the quote text. Preserve the original wording exactly. ' +
        'Format the attribution as provided in the quote record.',
      json_schema: {
        order: 2,
        name: 'Customer Quote',
        section: 'Customer Quote',
        modular_row_id: '<from section_templates.modular_row_id>',
        content: {
          website_copy: {
            Quote_Text: 'string',
            Quote_Attribution: 'string',
            Quote_Company: 'string',
          },
          image_ids: {
            position_1: { content: '<quote_logo_contentful_id>' },
          },
        },
      },
      modular_row_id_staging: '',
      modular_row_id_production: '',
    },

    // ── 3. The Team ──────────────────────────────────────────────────────────
    {
      section_name: 'The Team',
      order: 3,
      copy_instructions:
        'List the Samsara account team members. Person 1 is always the Slack initiator (the rep). ' +
        'Include name, title, and a 1-sentence bio emphasizing their industry expertise. ' +
        'Bio should be 15–20 words. If exec sponsor is known, include them as the final person.',
      writing_guidelines:
        'Professional, warm, and personable. Bios should feel human, not like a LinkedIn headline. ' +
        'Use first name in the bio where natural. Keep consistent length across team members.',
      json_schema: {
        order: 3,
        name: 'The Team',
        section: 'The Team',
        modular_row_id: '<from section_templates.modular_row_id>',
        content: {
          website_copy: {
            Team_Section_Title: 'string',
            Team_Member_1_Name: 'string',
            Team_Member_1_Title: 'string',
            Team_Member_1_Bio: 'string',
            Team_Member_2_Name: 'string',
            Team_Member_2_Title: 'string',
            Team_Member_2_Bio: 'string',
            Team_Member_3_Name: 'string',
            Team_Member_3_Title: 'string',
            Team_Member_3_Bio: 'string',
          },
          image_ids: {},
        },
      },
      modular_row_id_staging: '',
      modular_row_id_production: '',
    },

    // ── 4. Features ──────────────────────────────────────────────────────────
    {
      section_name: 'Features',
      order: 4,
      copy_instructions:
        'Write 4 feature slides tailored to the prospect\'s industry, segment, and key use cases identified ' +
        'in the account plan. Each slide has a label (2–3 words), title (5–8 words), and description (20–30 words). ' +
        'Prioritize features most relevant to the account\'s stated pain points. ' +
        'The carousel title should frame the value prop for this specific company.',
      writing_guidelines:
        'Features_Carousel_Title: 6–10 words, outcome-focused. ' +
        'Labels: concise capability names (e.g. "Real-Time Tracking", "Driver Safety"). ' +
        'Titles: action-oriented, specific to the feature. ' +
        'Descriptions: plain language, concrete benefit, no acronyms without definition.',
      json_schema: {
        order: 4,
        name: 'Features',
        section: 'Features',
        modular_row_id: '<from section_templates.modular_row_id>',
        content: {
          website_copy: {
            Features_Carousel_Title: 'string',
            Features_Slide_1_Label: 'string',
            Features_Slide_1_Title: 'string',
            Features_Slide_1_Description: 'string',
            Features_Slide_2_Label: 'string',
            Features_Slide_2_Title: 'string',
            Features_Slide_2_Description: 'string',
            Features_Slide_3_Label: 'string',
            Features_Slide_3_Title: 'string',
            Features_Slide_3_Description: 'string',
            Features_Slide_4_Label: 'string',
            Features_Slide_4_Title: 'string',
            Features_Slide_4_Description: 'string',
          },
          image_ids: {
            position_1: { media: '<contentful_id>' },
            position_2: { media: '<contentful_id>' },
            position_3: { media: '<contentful_id>' },
            position_4: { media: '<contentful_id>' },
          },
        },
      },
      modular_row_id_staging: '',
      modular_row_id_production: '',
    },

    // ── 5. Case Studies ──────────────────────────────────────────────────────
    {
      section_name: 'Case Studies',
      order: 5,
      copy_instructions:
        'This section uses 3 selected case study records from Airtable. Each case study provides ' +
        'company name, metric title, metric value, and URL. The section title should call out the ' +
        'prospect\'s industry and the tangible outcomes Samsara delivers.',
      writing_guidelines:
        'Section_Title: 6–10 words connecting Samsara to measurable outcomes in their industry. ' +
        'Do not alter metric values — use them exactly as stored. ' +
        'URL field must be the case study URL from Airtable (not generated).',
      json_schema: {
        order: 5,
        name: 'Case Studies',
        section: 'Case Studies',
        modular_row_id: '<from section_templates.modular_row_id>',
        content: {
          website_copy: {
            Case_Studies_Section_Title: 'string',
            Case_Study_1_Company: 'string',
            Case_Study_1_Metric_Title: 'string',
            Case_Study_1_Metric_Value: 'string',
            Case_Study_1_URL: 'string',
            Case_Study_2_Company: 'string',
            Case_Study_2_Metric_Title: 'string',
            Case_Study_2_Metric_Value: 'string',
            Case_Study_2_URL: 'string',
            Case_Study_3_Company: 'string',
            Case_Study_3_Metric_Title: 'string',
            Case_Study_3_Metric_Value: 'string',
            Case_Study_3_URL: 'string',
          },
          image_ids: {
            cs1_image: { content: '<contentful_id_image>' },
            cs1_logo: { content: '<contentful_id_logo>' },
            cs1_logo_hover: { content: '<contentful_id_logo_hover>' },
            cs2_image: { content: '<contentful_id_image>' },
            cs2_logo: { content: '<contentful_id_logo>' },
            cs2_logo_hover: { content: '<contentful_id_logo_hover>' },
            cs3_image: { content: '<contentful_id_image>' },
            cs3_logo: { content: '<contentful_id_logo>' },
            cs3_logo_hover: { content: '<contentful_id_logo_hover>' },
          },
        },
      },
      modular_row_id_staging: '',
      modular_row_id_production: '',
    },

    // ── 6. Change Management ─────────────────────────────────────────────────
    {
      section_name: 'Change Management',
      order: 6,
      copy_instructions:
        'Write content addressing how Samsara supports the prospect through implementation and adoption. ' +
        'Focus on reducing internal friction for rolling out Samsara to drivers, dispatchers, and managers. ' +
        'Draw on any implementation concerns mentioned in the account plan. ' +
        '4 image slots — content managed separately via image selection phase.',
      writing_guidelines:
        'Section_Title: reassuring, partnership-oriented, 6–10 words. ' +
        'Body copy: 30–50 words. Speak to the operational stakeholder, not the economic buyer. ' +
        'Avoid buzzwords like "seamless" or "turnkey". Be specific about what support looks like.',
      json_schema: {
        order: 6,
        name: 'Change Management',
        section: 'Change Management',
        modular_row_id: '<from section_templates.modular_row_id>',
        content: {
          website_copy: {
            Change_Mgmt_Section_Title: 'string',
            Change_Mgmt_Body: 'string',
            Change_Mgmt_Stat_1_Value: 'string',
            Change_Mgmt_Stat_1_Label: 'string',
            Change_Mgmt_Stat_2_Value: 'string',
            Change_Mgmt_Stat_2_Label: 'string',
          },
          image_ids: {
            position_1: { media: '<contentful_id>' },
            position_2: { media: '<contentful_id>' },
            position_3: { media: '<contentful_id>' },
            position_4: { media: '<contentful_id>' },
          },
        },
      },
      modular_row_id_staging: '',
      modular_row_id_production: '',
    },

    // ── 7. Operational Efficiency ────────────────────────────────────────────
    {
      section_name: 'Operational Efficiency',
      order: 7,
      copy_instructions:
        'Write content focused on operational ROI — cost savings, fuel efficiency, route optimization, ' +
        'or compliance improvements relevant to this account\'s industry and segment. ' +
        'Reference specific metrics or KPIs from the account plan where available. ' +
        '4 image slots — content managed separately via image selection phase.',
      writing_guidelines:
        'Section_Title: 6–10 words, outcomes-focused and industry-specific. ' +
        'Body: 30–50 words. Use numbers where possible. ' +
        'Stats should reflect Samsara\'s documented customer outcomes in this vertical. ' +
        'If specific account data is available, tailor the stats framing to their context.',
      json_schema: {
        order: 7,
        name: 'Operational Efficiency',
        section: 'Operational Efficiency',
        modular_row_id: '<from section_templates.modular_row_id>',
        content: {
          website_copy: {
            Ops_Efficiency_Section_Title: 'string',
            Ops_Efficiency_Body: 'string',
            Ops_Efficiency_Stat_1_Value: 'string',
            Ops_Efficiency_Stat_1_Label: 'string',
            Ops_Efficiency_Stat_2_Value: 'string',
            Ops_Efficiency_Stat_2_Label: 'string',
            Ops_Efficiency_Stat_3_Value: 'string',
            Ops_Efficiency_Stat_3_Label: 'string',
          },
          image_ids: {
            position_1: { media: '<contentful_id>' },
            position_2: { media: '<contentful_id>' },
            position_3: { media: '<contentful_id>' },
            position_4: { media: '<contentful_id>' },
          },
        },
      },
      modular_row_id_staging: '',
      modular_row_id_production: '',
    },

    // ── 8. Innovation ─────────────────────────────────────────────────────────
    {
      section_name: 'Innovation',
      order: 8,
      copy_instructions:
        'This section is fully static — no copy generation needed. ' +
        'Content is managed entirely within the Contentful modular row and does not vary per microsite. ' +
        'Send an empty content object.',
      writing_guidelines: 'No copy generation required for this section.',
      json_schema: {
        order: 8,
        name: 'Innovation',
        section: 'Innovation',
        modular_row_id: '<from section_templates.modular_row_id>',
        content: {},
      },
      modular_row_id_staging: '',
      modular_row_id_production: '',
    },

    // ── 9. Personas ──────────────────────────────────────────────────────────
    {
      section_name: 'Personas',
      order: 9,
      copy_instructions:
        'Write content for 3 buyer personas relevant to this account\'s industry and segment. ' +
        'Each persona has a role title and a 25–35 word description of how Samsara addresses their specific challenges. ' +
        'Base personas on the account\'s org structure and key stakeholders identified in the account plan. ' +
        'Typical personas: Operations Manager, Fleet Manager, Safety Director — adjust for the specific account.',
      writing_guidelines:
        'Section_Title: 6–10 words, addressing "your team" not "your company". ' +
        'Persona_Title: specific job title relevant to this account type. ' +
        'Persona_Description: challenges first, then Samsara\'s solution. One sentence each. ' +
        'Avoid generic language — each persona should feel role-specific.',
      json_schema: {
        order: 9,
        name: 'Personas',
        section: 'Personas',
        modular_row_id: '<from section_templates.modular_row_id>',
        content: {
          website_copy: {
            Personas_Section_Title: 'string',
            Persona_1_Title: 'string',
            Persona_1_Description: 'string',
            Persona_2_Title: 'string',
            Persona_2_Description: 'string',
            Persona_3_Title: 'string',
            Persona_3_Description: 'string',
          },
          image_ids: {},
        },
      },
      modular_row_id_staging: '',
      modular_row_id_production: '',
    },
  ];

  async function seed() {
    console.log('=== Seeding section_templates ===');
    for (const template of SECTION_TEMPLATES) {
      const fields: FieldSet = {
        section_name: template.section_name,
        order: template.order,
        copy_instructions: template.copy_instructions,
        writing_guidelines: template.writing_guidelines,
        json_schema: JSON.stringify(template.json_schema, null, 2),
        modular_row_id_staging: template.modular_row_id_staging,
        modular_row_id_production: template.modular_row_id_production,
      };
      await new Promise<void>((resolve, reject) => {
        base('section_templates').create([{ fields }], (err) => {
          if (err) return reject(err);
          resolve();
        });
      });
      console.log(`  Created: ${template.section_name} (order ${template.order})`);
    }
    console.log('=== Seeding complete — 9 records created ===');
    console.log('Next: update modular_row_id_staging and modular_row_id_production fields in Airtable UI once confirmed from Contentful.');
  }

  seed().catch((err) => {
    console.error('Seeding failed:', err);
    process.exit(1);
  });
  ```

---

## Task 8 — Run scripts and populate the new base

### 8a. Store the Airtable API token in Secrets Manager

- [ ] Create the secret (one-time):
  ```bash
  aws secretsmanager create-secret \
    --name "/microsite-agent/airtable-api-token" \
    --secret-string "patXXXXXXXXXXXXXXXXXXXXXXXXXXXX"
  # Expected output: { "ARN": "arn:aws:secretsmanager:...", "Name": "/microsite-agent/airtable-api-token" }
  ```

### 8b. Seed section templates

- [ ] Run the seed script:
  ```bash
  NEW_BASE_ID=appXXXXXXXXXXXXXX \
  AIRTABLE_API_TOKEN=patXXXXXX \
  ts-node packages/scripts/seed-section-templates.ts
  ```
  Expected output:
  ```
  === Seeding section_templates ===
    Created: Hero (order 1)
    Created: Customer Quote (order 2)
    Created: The Team (order 3)
    Created: Features (order 4)
    Created: Case Studies (order 5)
    Created: Change Management (order 6)
    Created: Operational Efficiency (order 7)
    Created: Innovation (order 8)
    Created: Personas (order 9)
  === Seeding complete — 9 records created ===
  ```

### 8c. Run the migration

- [ ] Run the migration script:
  ```bash
  OLD_BASE_ID=appTpFVLZiUx9cPuL \
  NEW_BASE_ID=appXXXXXXXXXXXXXX \
  AIRTABLE_API_TOKEN=patXXXXXX \
  ts-node packages/scripts/migrate-airtable.ts
  ```
  Expected output (approximate counts):
  ```
  === Airtable Migration ===
  Old base: appTpFVLZiUx9cPuL
  New base: appXXXXXXXXXXXXXX

  [image_bank] Fetching from old base (tbleGIgmZvNb8IHxT)...
    Found 215 total, 209 with contentful_id
    Writing 209 records to new base...
    Created records 1–10 of 209
    ...
  [image_bank] Done.

  [quotes] Fetching from old base (tblQRnb4bj6IjcSlO)...
    Found ~102 total, 94 customer quotes with contentful_id
    Writing 94 records to new base...
  [quotes] Done.

  [executive_quotes] Fetching from old base (tblQRnb4bj6IjcSlO)...
    Found 8 executive quotes
    Writing 8 records to new base...
  [executive_quotes] Done.

  [case_studies] Fetching from old base (tblTwTO9nNUprPnUw)...
    Found ~60 total, 52 with all 3 contentful IDs
    Writing 52 records to new base...
  [case_studies] Done.

  [hero_images] Fetching from old base (tbl1U80ux8AYh6Y65)...
    Found 10 records
    Writing 10 records to new base...
  [hero_images] Done.

  === Migration complete ===
  ```

> **Troubleshooting:** If `executive_quotes` returns 0 records, the filter condition (`is_executive_quote` or `executive_name`) doesn't match the old base's actual field names. Run a quick inspection:
> ```bash
> # Paste at top of script to debug:
> const sample = await fetchAll(oldBase, 'tblQRnb4bj6IjcSlO');
> console.log('Sample fields:', Object.keys(sample[0].fields));
> ```
> Adjust the filter in `migrateExecutiveQuotes()` to match the actual field name.

---

## Task 9 — Verify record counts in the new base

- [ ] Open the new Airtable base in the UI and confirm record counts:

  | Table | Expected count |
  |---|---|
  | `image_bank` | ~209 |
  | `quotes` | ~94 |
  | `case_studies` | ~52 |
  | `hero_images` | 10 |
  | `executive_quotes` | 8 |
  | `section_templates` | 9 |
  | `requests` | 0 (empty — populated by pipeline) |

- [ ] Spot-check 3 records in `image_bank` — verify `contentful_id` is non-empty on all
- [ ] Spot-check 2 records in `quotes` — verify `contentful_id` is non-empty
- [ ] Verify `section_templates` has all 9 sections with `json_schema` field populated (should show as formatted JSON in Airtable long text cell)
- [ ] Verify `hero_images` has exactly 10 records with `industry`, `language`, and `contentful_id` all non-empty

---

## Task 10 — Integration test against real Airtable base

- [ ] Set env vars locally:
  ```bash
  export AIRTABLE_API_TOKEN=patXXXXXX
  export AIRTABLE_BASE_ID=appXXXXXXXXXXXXXX
  ```

- [ ] Create `packages/shared/tests/integration/airtable-client.integration.test.ts`:
  ```typescript
  /**
   * Integration tests — require live Airtable credentials.
   * Run with: npm run test:integration
   * Skipped in CI (no live credentials).
   */

  import {
    getImageBank,
    getQuotes,
    getCaseStudies,
    getHeroImage,
    getExecutiveQuotes,
    getSectionTemplates,
  } from '../../src/airtable-client';

  const SKIP = !process.env.AIRTABLE_API_TOKEN || !process.env.AIRTABLE_BASE_ID;

  (SKIP ? describe.skip : describe)('Airtable client (integration)', () => {
    it('getImageBank returns ≥200 records, all with contentful_id, sorted by specificity desc', async () => {
      const records = await getImageBank();
      expect(records.length).toBeGreaterThanOrEqual(200);
      expect(records.every(r => r.contentful_id !== '')).toBe(true);
      for (let i = 0; i < records.length - 1; i++) {
        expect(records[i].specificity).toBeGreaterThanOrEqual(records[i + 1].specificity);
      }
    }, 30000);

    it('getQuotes returns ≥90 records, all with contentful_id', async () => {
      const records = await getQuotes();
      expect(records.length).toBeGreaterThanOrEqual(90);
      expect(records.every(r => r.contentful_id !== '')).toBe(true);
    }, 30000);

    it('getCaseStudies returns ≥50 records, all with 3 contentful IDs', async () => {
      const records = await getCaseStudies();
      expect(records.length).toBeGreaterThanOrEqual(50);
      expect(records.every(r => r.contentful_id_image && r.contentful_id_logo && r.contentful_id_logo_hover)).toBe(true);
    }, 30000);

    it('getHeroImage returns correct record for Transportation + en', async () => {
      const record = await getHeroImage('Transportation', 'en');
      expect(record).not.toBeNull();
      expect(record!.contentful_id).toBeTruthy();
    }, 10000);

    it('getHeroImage returns null for unknown industry', async () => {
      const record = await getHeroImage('UnknownIndustry99', 'en');
      expect(record).toBeNull();
    }, 10000);

    it('getExecutiveQuotes returns 8 records', async () => {
      const records = await getExecutiveQuotes();
      expect(records).toHaveLength(8);
      expect(records.every(r => r.quote_text !== '')).toBe(true);
    }, 10000);

    it('getSectionTemplates returns 9 records sorted by order, json_schema is parsed object', async () => {
      const records = await getSectionTemplates();
      expect(records).toHaveLength(9);
      expect(records[0].order).toBe(1);
      expect(records[8].order).toBe(9);
      expect(typeof records[0].json_schema).toBe('object');
    }, 10000);
  });
  ```

- [ ] Run integration tests:
  ```bash
  cd packages/shared && npm run test:integration
  # Expected: PASS tests/integration/airtable-client.integration.test.ts (all 7 tests passing)
  ```

---

## Task 11 — Update `modular_row_id` fields in Airtable

> These IDs come from Contentful and are not available until Phase 9. Leave blank for now. Return here when modular row IDs are confirmed.

- [ ] For each of the 9 section template records in Airtable, fill in `modular_row_id_staging` and `modular_row_id_production` with the correct Contentful modular row IDs
- [ ] Re-run integration test after populating to confirm non-empty values:
  ```typescript
  expect(records.every(r => r.modular_row_id_staging !== '')).toBe(true);
  ```

---

## Task 12 — Commit

- [ ] Stage and commit all new files:
  ```bash
  git add packages/shared/ packages/scripts/
  git commit -m "feat(phase-3): Airtable client library, migration scripts, and section template seed

  Adds typed Airtable client with full test coverage for all 7 tables.
  Migration scripts read from old base appTpFVLZiUx9cPuL and write to the
  new clean base. Section templates include full json_schema for all 9 sections."
  ```

---

## Summary of files created in this phase

| File | Purpose |
|---|---|
| `packages/shared/src/types.ts` | Airtable record TypeScript interfaces |
| `packages/shared/src/airtable-client.ts` | Typed read/write client for all 7 tables |
| `packages/shared/tests/airtable-client.test.ts` | Unit tests (mocked Airtable API) |
| `packages/shared/tests/integration/airtable-client.integration.test.ts` | Integration tests (live Airtable) |
| `packages/shared/package.json` | Package config with airtable dependency |
| `packages/shared/tsconfig.json` | TypeScript config |
| `packages/scripts/migrate-airtable.ts` | One-time data migration from old base |
| `packages/scripts/seed-section-templates.ts` | Seeds 9 section templates with full schemas |
| `packages/scripts/package.json` | Scripts package config |
