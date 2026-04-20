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
        ↓  direct TypeScript function calls
   Pipeline Steps (existing Lambda handler code, reused unchanged)
        ↓  external APIs
   Anthropic · Contentful · Tavily · Samsara Build API · Airtable libraries
        ↓  on completion or failure
   POST callback_url { job_id, result_url | error }  (if provided)
```

The vibe is **stateless compute + Airtable state**. No SQS, no Step Functions, no DynamoDB.

---

## API

### `POST /api/run`

Accepts all pipeline inputs. Starts the pipeline asynchronously. Returns immediately.

**Request body:**
```json
{
  "account_name": "Acme Corp",
  "exec_sponsor": "Jane Doe",
  "pdf_base64": "<base64 encoded PDF>",
  "logo_base64": "<base64 encoded PNG/SVG>",
  "callback_url": "https://optional.endpoint/callback"
}
```

**Response:** `202 Accepted`
```json
{ "job_id": "uuid-v4" }
```

**Validation errors:** `400 Bad Request` with `{ "error": "missing field: account_name" }`

---

### `GET /api/status/:job_id`

Polls job state. Safe to call repeatedly.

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

## Pipeline Runner

Replaces Step Functions. A single TypeScript async function that:

1. Writes `/tmp/{job_id}/account-plan.pdf` and `/tmp/{job_id}/logo.png` from the base64 inputs
2. Updates Airtable job row to `status: running` before each step
3. Runs steps in this order, mirroring the SFN definition:

```
[parallel]  accountPlanAnalysis  +  webResearch
            companyReport
[parallel]  heroImage  +  execQuote  +  customerQuote  +  caseStudies  +  logoCompositing
            copyGeneration
            imageSelection
            buildTrigger
```

4. On success: updates job to `status: completed`, sets `result_url`, POSTs callback if provided
5. On any step throw: updates job to `status: failed`, sets `error: "<step>: <message>"`, POSTs callback if provided

All existing pipeline Lambda handler modules are imported directly as TypeScript functions — no invocation overhead, no cold starts. The `/tmp` directory is ephemeral and only needs to survive the ~15 min duration of a single run.

**No retries** at the runner level. The SFN retry logic existed for Lambda cold-start reliability; in-process calls don't need it. The `buildTrigger` step retains its own internal 40-poll timeout (~10 min).

---

## State: Airtable Pipeline Jobs Table

**Base:** `app4WpvOE4vE5xDSz`
**Table:** `Pipeline Jobs` (`tblkjWVD8uxnrJ6mj`)

| Field | Type | Purpose |
|---|---|---|
| `job_id` | singleLineText (primary) | UUID, set at job creation |
| `status` | singleSelect | `pending` → `running` → `completed` / `failed` |
| `current_step` | singleLineText | Updated before each step |
| `account_name` | singleLineText | For human readability in Airtable |
| `exec_sponsor` | singleLineText | For human readability in Airtable |
| `result_url` | url | Staging URL on success |
| `error` | multilineText | Error message on failure |
| `callback_url` | url | POSTed to on completion/failure |
| `created_at` | dateTime | Set at job creation |

**Partial recovery:** not supported in v1. If the container restarts mid-run, the job stays `status: running`. Callers can detect stale jobs by observing that `GET /api/status` returns `running` indefinitely. A future improvement can add a `updated_at` field and a staleness threshold.

---

## Airtable Libraries (read-only)

The pipeline reads these existing tables — no changes needed:

| Table | Table ID | Used by |
|---|---|---|
| `Image Bank` | `tbleGIgmZvNb8IHxT` | image-selection |
| `Quotes` | `tbllO6FD5mb8cVu78` | customer-quote |
| `Case Studies` | `tblTwTO9nNUprPnUw` | case-studies |
| `Executive Quotes` | `tblQRnb4bj6IjcSlO` | executive-quote |
| `Hero Image` | `tbl1U80ux8AYh6Y65` | hero-image |
| `Samsara Org` | `tblnaIPBfiVqmddhe` | team-resolution |
| `Website Templates` | `tbl9n6PSBQNIZp0Nj` | copy-generation |

---

## File Handling

- PDF and logo arrive as base64 strings in the `POST /api/run` body
- Written to `/tmp/{job_id}/account-plan.pdf` and `/tmp/{job_id}/logo.png` at job start
- Pipeline steps that previously read from S3 receive the local `/tmp` path instead
- `/tmp` contents are cleaned up after the pipeline completes or fails
- Logo compositing still uploads the composited result to Contentful (unchanged)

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

```
vibes/microsite-pipeline/
├── vibe.json
├── Dockerfile
├── package.json
├── vite.config.js          ← vitest config only (no React build needed)
├── .env.example
├── .gitignore
└── src/
    └── server/
        ├── index.js            ← Express app, /healthz, /api/run, /api/status
        ├── middleware/
        │   ├── auth.js         ← X-Api-Key check
        └── pipeline/
            ├── runner.ts       ← Sequential pipeline orchestrator
            ├── airtable.ts     ← Job state CRUD (Pipeline Jobs table)
            └── steps/          ← Re-exports of existing Lambda handlers
        └── __tests__/
            ├── runner.test.ts
            └── server.test.js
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
| `TAVILY_API_KEY` | For web research step |
| `SAMSARA_BUILD_API_TOKEN` | For build-trigger step |

All injected at deploy time via vibe environment configuration. Never committed.

---

## Out of Scope (v1)

- Web UI / status dashboard
- Job retry / resume after container restart
- Multi-tenant isolation (single shared container)
- Rate limiting on `POST /api/run`
- WhatsApp / Slack notification built into the vibe (handled by `callback_url`)
