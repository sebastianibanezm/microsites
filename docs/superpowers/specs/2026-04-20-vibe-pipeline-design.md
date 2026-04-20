# Microsite Pipeline Vibe — Design Spec

**Date:** 2026-04-20
**Author:** Sebastian Ibanez
**Status:** Approved

---

## Problem

AWS access is not yet available. The microsite pipeline needs a way to run and be tested without Lambda, Step Functions, SQS, or DynamoDB. The Slack intake layer (Lambda 1) already exists elsewhere. Only the pipeline execution layer (Lambda 2) needs to be re-platformed.

---

## Solution

Containerize the pipeline as a vibe deployed to `vibes.samsara.com`. The vibe exposes a REST API that accepts all inputs upfront, runs the pipeline sequentially in-process, and stores job state in Airtable. An optional `callback_url` supports future Slack re-integration without any changes to the vibe.

---

## Architecture

```
Caller (Postman / Claude Code script / future Slack bot)
        ↓  POST /api/run  (all inputs + optional callback_url)
   Express API Layer  →  returns { job_id } immediately (202)
        ↓  async, non-blocking
   Pipeline Runner  ←→  Airtable: Pipeline Jobs table (job state)
        ↓  calls step functions with explicit data, no AWS
   Pipeline Steps (core business logic modules, adapted — see AWS Shim Strategy)
        ↓  external APIs
   Anthropic · Contentful · Tavily · Samsara Build API · Airtable libraries
        ↓  on completion or failure
   POST callback_url { job_id, result_url | error }  (if provided)
```

The vibe is **stateless compute + Airtable state**. No SQS, no Step Functions, no DynamoDB, no Secrets Manager.

---

## API

### `POST /api/run`

Accepts all pipeline inputs. Starts the pipeline asynchronously. Returns immediately.

**Request body:**
```json
{
  "account_name": "Acme Corp",
  "exec_sponsor": "Jane Doe",
  "pdf_base64": "<base64 encoded PDF, max 20MB — required>",
  "logo_base64": "<base64 encoded PNG/SVG, max 5MB — required>",
  "callback_url": "https://optional.endpoint/callback"
}
```

All four non-`callback_url` fields are required. Missing any returns `400`.

**Response:** `202 Accepted`
```json
{ "job_id": "uuid-v4" }
```

**Validation errors:** `400 Bad Request` with `{ "error": "missing field: account_name" }`

**Concurrency:** v1 accepts concurrent requests but each run is isolated by `job_id`. No queue — if the container is resource-constrained, callers will see slow responses, not errors. Running one job at a time is recommended for initial testing.

---

### `GET /api/status/:job_id`

Polls job state. Safe to call repeatedly. Airtable rate limit is 5 req/s — polling faster than once per 5 seconds is unnecessary.

**Response:** `200 OK`
```json
{
  "job_id": "abc-123",
  "status": "running",
  "current_step": "copy_generation",
  "result_url": null,
  "error": null
}
```

When complete: `status: "completed"`, `result_url: "https://staging.samsara.com/..."`.
When failed: `status: "failed"`, `error: "<step>: <message>"`.
Unknown job: `404 Not Found`.

---

### `GET /healthz`

Required by ALB. Returns `200 { "status": "ok" }`. No auth required.

---

## Authentication

Programmatic callers pass a shared secret in the `X-Api-Key` header. The key is set as a vibe environment variable (`API_KEY`). The `/healthz` endpoint is exempt. The standard vibe `_oauth2_proxy` cookie is not used — this is a headless API.

---

## AWS Shim Strategy

The existing Lambda handler code uses AWS services that the vibe does not have access to. The shim strategy replaces each AWS dependency:

| AWS Service | Lambda usage | Vibe replacement |
|---|---|---|
| Secrets Manager (`getSecret()`) | API keys for Anthropic, Contentful, Airtable, build API | Env vars injected at deploy time. Step functions receive API keys as explicit parameters instead of calling `getSecret()`. |
| DynamoDB (`getSession()`, `updateSession()`) | Session state between steps | Eliminated. The runner maintains an in-memory `JobContext` object that accumulates step outputs and is passed explicitly to each step. |
| S3 (read PDF) | `pdf-extractor.ts` reads the PDF from S3 | Local file path: PDF is decoded from base64 and written to `/tmp/{job_id}/account-plan.pdf` before the pipeline starts. Step receives a file path. |
| S3 (read logo) | `logo-compositing` reads the logo from S3 | Local file path: logo is written to `/tmp/{job_id}/logo.png`. Step receives a file path. |
| S3 (write logo) | `logo-compositing` was not writing output to S3 | N/A — output goes directly to Contentful. |

**Implementation approach:** Write new step wrapper functions in `src/server/pipeline/steps/` that call the core business logic functions (e.g., `extractPdfText`, `analyzePlan`, `synthesizeReport`) directly with explicit parameters, bypassing the AWS-coupled Lambda handler `index.ts` files. The core logic modules themselves do not call AWS — only the handler wrappers do.

**`exec_sponsor` field:** The existing `report-synthesizer.ts` derives exec sponsor entirely from SamsaraGPT data. In the vibe, the `exec_sponsor` value from `POST /api/run` is passed as a hint to `companyReport` — if SamsaraGPT is unavailable or returns no exec sponsor, the provided value is used as fallback. If SamsaraGPT returns one, that takes precedence (it includes job title). This matches the spirit of the existing code without overriding enriched data.

---

## Pipeline Runner — Step Data Flow

The runner maintains a `JobContext` object that grows as steps complete. Each step receives only what it needs.

```typescript
interface JobContext {
  job_id: string;
  account_name: string;
  exec_sponsor: string;          // from POST /api/run
  pdf_path: string;              // /tmp/{job_id}/account-plan.pdf
  logo_path: string;             // /tmp/{job_id}/logo.png

  // populated by steps:
  account_plan_summary?: AccountPlanSummary;
  web_research_summary?: string;
  samsaragpt_response?: SamsaraGPTResponse | null;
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
```

**Step execution order:**

```
1. [parallel]
   accountPlanAnalysis(pdf_path, account_name, anthropic_key)
     → account_plan_summary

   webResearch(account_name, tavily_key, samsaragpt_url, samsaragpt_key)
     → web_research_summary, samsaragpt_response

2. companyReport(account_plan_summary, web_research_summary, samsaragpt_response, exec_sponsor, anthropic_key)
     → company_report

3. [parallel]
   heroImage(company_report, airtable_key)
     → hero_image_contentful_id

   execQuote(company_report.exec_sponsor?.name ?? exec_sponsor, company_report, airtable_key, anthropic_key)
     → exec_quote { text, contentful_id }
     // receives the resolved name from company_report (SamsaraGPT-enriched) if present,
     // falls back to the raw hint from POST /api/run

   customerQuote(company_report, airtable_key, anthropic_key)
     → customer_quote_contentful_id

   caseStudies(company_report, airtable_key, anthropic_key)
     → case_studies[]

   logoCompositing(logo_path, contentful_management_token, contentful_space_id, contentful_environment)
     → logo_asset_id
     // contentful_environment = "staging" for the vibe; "master" for production

   (teamResolution eliminated — exec_sponsor provided upfront)

4. copyGeneration(company_report, exec_quote.text, airtable_key, anthropic_key)
     → generated_sections[]

5. imageSelection(generated_sections, company_report, airtable_key, anthropic_key)
     → section_images

6. buildTrigger(account_name, generated_sections, section_images, logo_asset_id,
                hero_image_contentful_id, exec_quote, customer_quote_contentful_id,
                case_studies, company_report, build_api_token, airtable_key)
     → staging_url
```

The runner writes `current_step` to Airtable before each step group. On any throw, it catches, writes `failed` + `"<step>: <message>"` to Airtable, and stops.

---

## State: Airtable Pipeline Jobs Table

**Base:** `app4WpvOE4vE5xDSz`
**Table:** `Pipeline Jobs` (`tblkjWVD8uxnrJ6mj`)

| Field | Type | Purpose |
|---|---|---|
| `job_id` | singleLineText (primary) | UUID, set at job creation |
| `status` | singleSelect | `pending` → `running` → `completed` / `failed` |
| `current_step` | singleLineText | Updated before each step group |
| `account_name` | singleLineText | For human readability in Airtable |
| `exec_sponsor` | singleLineText | For human readability in Airtable |
| `result_url` | url | Staging URL on success |
| `error` | multilineText | Error message on failure |
| `callback_url` | url | POSTed to on completion/failure |
| `created_at` | dateTime | Set at job creation |

**Partial recovery:** not supported in v1. If the container restarts mid-run, the job stays `status: running`. Callers can detect stale jobs by checking that `GET /api/status` returns `running` for longer than 20 minutes.

---

## Airtable Libraries (read-only)

The pipeline reads these existing tables — no schema changes needed:

| Table | Table ID | Used by |
|---|---|---|
| `Image Bank` | `tbleGIgmZvNb8IHxT` | image-selection |
| `Quotes` | `tbllO6FD5mb8cVu78` | customer-quote |
| `Case Studies` | `tblTwTO9nNUprPnUw` | case-studies |
| `Executive Quotes` | `tblQRnb4bj6IjcSlO` | executive-quote |
| `Hero Image` | `tbl1U80ux8AYh6Y65` | hero-image |
| `Samsara Org` | `tblnaIPBfiVqmddhe` | ~~team-resolution~~ (not used in v1 — teamResolution step eliminated) |
| `Website Templates` | `tbl9n6PSBQNIZp0Nj` | copy-generation |

---

## File Handling

- PDF and logo arrive as base64 strings in `POST /api/run` (max 20MB PDF, 5MB logo — validated at API boundary)
- Written to `/tmp/{job_id}/account-plan.pdf` and `/tmp/{job_id}/logo.png` at job start
- Step wrapper functions receive the local file path — no S3 reads
- `/tmp` cleanup runs in a `finally` block — it always executes whether the pipeline succeeds, fails, or throws. If the container crashes mid-run (SIGKILL), the `/tmp/{job_id}/` directory is not cleaned up. This is acceptable in v1: files are small (~25MB max per job) and the container filesystem is ephemeral anyway (reset on redeploy).
- Logo compositing reads from `/tmp`, composites with the Samsara wordmark, and uploads the result directly to Contentful

---

## Error Handling

| Scenario | Behavior |
|---|---|
| Step throws | Catch, write `failed` + error to Airtable, POST callback, stop pipeline |
| `buildTrigger` timeout | Already handled internally; surfaces as a thrown error to the runner |
| Container restart mid-run | Job stuck at `running` — no auto-recovery in v1 |
| Invalid `POST /api/run` body | Return `400` before starting any pipeline work |
| Unknown `job_id` on status | Return `404` |
| Missing `X-Api-Key` | Return `401` |

---

## Testing

- Unit tests for the pipeline runner: mock each step, verify ordering, Airtable writes, and error capture
- Integration test for `POST /api/run` → `GET /api/status` round-trip with all steps mocked
- `GET /healthz` returns `200` (required by vibe scaffold)
- `GET /api/status/unknown-id` returns `404`
- Missing `X-Api-Key` returns `401`
- Existing Lambda handler unit tests remain in the monorepo unchanged

---

## Vibe Structure

All server code is TypeScript (compiled by ts-node or esbuild in the Dockerfile). The `index.ts` entry point is TypeScript, not JS.

```
vibes/microsite-pipeline/
├── vibe.json
├── Dockerfile
├── package.json
├── tsconfig.json
├── .env.example
├── .gitignore
└── src/
    └── server/
        ├── index.ts                ← Express app, /healthz, /api/run, /api/status
        ├── middleware/
        │   └── auth.ts             ← X-Api-Key check
        └── pipeline/
            ├── runner.ts           ← Sequential pipeline orchestrator, JobContext
            ├── airtable-jobs.ts    ← Job state CRUD (Pipeline Jobs table)
            └── steps/
                ├── account-plan-analysis.ts
                ├── web-research.ts
                ├── company-report.ts
                ├── hero-image.ts
                ├── exec-quote.ts
                ├── customer-quote.ts
                ├── case-studies.ts
                ├── logo-compositing.ts
                ├── copy-generation.ts
                ├── image-selection.ts
                └── build-trigger.ts
        └── __tests__/
            ├── runner.test.ts
            └── server.test.ts
```

No React client — this is a headless API vibe.

---

## Environment Variables

| Variable | Purpose |
|---|---|
| `API_KEY` | Shared secret for `X-Api-Key` auth |
| `AIRTABLE_API_KEY` | Airtable personal access token |
| `AIRTABLE_BASE_ID` | `app4WpvOE4vE5xDSz` |
| `ANTHROPIC_API_KEY` | For Claude API calls in pipeline steps |
| `CONTENTFUL_MANAGEMENT_TOKEN` | For logo compositing upload |
| `CONTENTFUL_SPACE_ID` | Contentful space to upload composited logo into |
| `CONTENTFUL_ENVIRONMENT` | Contentful environment to target — use `staging` for the vibe; `master` for production |
| `TAVILY_API_KEY` | For web research step |
| `SAMSARAGPT_API_URL` | Internal SamsaraGPT endpoint (e.g. `https://...`) |
| `SAMSARAGPT_API_KEY` | SamsaraGPT credential (omit or set `SAMSARAGPT_STUB=true` to skip) |
| `SAMSARAGPT_STUB` | Set to `true` to skip SamsaraGPT and use public research only |
| `SAMSARA_BUILD_API_TOKEN` | For build-trigger step |

All injected at deploy time via vibe environment configuration. Never committed.

---

## Out of Scope (v1)

- Web UI / status dashboard
- Job retry / resume after container restart
- Multi-tenant isolation (single shared container)
- Hard concurrency limit / queue on `POST /api/run`
- Slack notification built into the vibe (handled by `callback_url`)
