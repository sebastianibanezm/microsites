# Samsara Microsite Agent — Design Spec
**Date:** 2026-04-16  
**Status:** Draft v4  
**Author:** Sebastian Ibanez

---

## 1. Problem Statement

Samsara sales reps create custom microsites for enterprise prospects using a process that requires interacting with 6+ tools (Airtable, Figma, Contentful, a visual workflow builder, SamsaraGPT chat, and a JSON builder). The process takes hours per site, is error-prone (race conditions cause duplicate images, manual copy-paste introduces mistakes), and requires deep familiarity with the system. Most of the decisions made manually are deterministic given the available data.

**Goal:** A sales rep sends a Slack message and receives a staging URL. Everything in between is automated.

---

## 2. User Experience

### Entry Point
The sales rep opens a Slack DM with the Samsara Microsite Bot and types anything to start (e.g. "new site" or "build a microsite").

### Conversation Flow
The bot collects the minimum required inputs in sequence:

```
Bot:  Ready to build your microsite. What's the account name?
User: CHS Transportation and Logistics

Bot:  Got it. Please upload the Account Plan PDF.
User: [uploads PDF]

Bot:  Thanks. Now upload the company logo as a PNG.
User: [uploads PNG]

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

### Authorization
Only authorized Samsara users may trigger pipeline runs. On every incoming message, the bot checks the Slack user ID against an allowlist stored in DynamoDB (`ALLOWLIST#users`). Unauthorized users receive: _"Sorry, you're not authorized to use this bot. Contact the Growth team to request access."_ No job is enqueued.

The allowlist is managed via a separate Slack slash command `/microsite-admin` restricted to Growth team admins.

---

## 3. System Architecture

### Infrastructure (all inside Samsara's AWS account)

```
Slack DM
  → AWS API Gateway (HTTPS endpoint)
  → Lambda A: Webhook Handler
      - Validates Slack signing secret
      - Checks user authorization (DynamoDB allowlist)
      - Acknowledges Slack in <1s
      - Enqueues job to SQS (with deduplication via job ID)
  → AWS SQS FIFO Queue (per-user ordering, exactly-once delivery)
  → Lambda C: Step Functions Trigger
      - Consumes messages from SQS (MessageGroupId = job_id, see note below)
      - Checks DynamoDB session status before starting: if status is "abandoned", discards message and exits (no Step Functions execution started)
      - Starts a new Step Functions execution with job context as input
  → AWS Step Functions State Machine
      - Orchestrates full pipeline via individual Lambda functions per phase
      - Checkpoints each phase in DynamoDB
      - Sends Slack progress updates at each step
      - Supports waitForTaskToken pauses for human-in-the-loop steps
      - No overall time limit (individual Lambdas each within 15 min)
  → Returns staging URL via Slack on completion
```

**SQS FIFO MessageGroupId strategy:**  
Lambda A sets `MessageGroupId = job_id` (UUID) when enqueuing. This means no per-user ordering at the queue level — but that is intentional. Using `slack_user_id` as the group ID would cause a slow in-progress job to block all subsequent messages from that user, including cancellations and new requests. Instead, session ordering and conflict resolution are handled at the application layer: Lambda A marks old sessions `abandoned` in DynamoDB before enqueuing a new job, and Lambda C checks session status before starting any Step Functions execution (discarding messages for abandoned sessions).

**Why Step Functions instead of Lambda B:**  
AWS Lambda has a hard 15-minute execution limit. The full pipeline (9 sequential LLM calls + parallel asset resolution + web research + SamsaraGPT queries) will routinely exceed this. AWS Step Functions orchestrates individual Lambda functions per pipeline phase, each within the 15-minute limit, with the overall workflow having no time cap. It also provides built-in checkpointing, retry logic, and visual pipeline monitoring.

### AWS Services

| Service | Purpose |
|---|---|
| API Gateway | HTTPS endpoint for Slack webhook |
| Lambda A | Webhook handler (instant Slack ack, auth check, enqueue) |
| Lambda C | SQS consumer — starts Step Functions execution |
| SQS FIFO | Job queue — exactly-once delivery, per-user ordering |
| Step Functions | Pipeline orchestrator — stateful, long-running, checkpointed |
| Lambda (×N) | One per pipeline phase, invoked by Step Functions |
| DynamoDB | Conversation state, session management, allowlist, usage tracking |
| S3 | Temporary file storage (PDFs, logos — 24h TTL lifecycle policy) |
| Secrets Manager | All API credentials |
| IAM | Per-Lambda least-privilege roles |

### External Integrations

| System | How used | Direction |
|---|---|---|
| Slack Bolt SDK | User interface, progress updates | Bidirectional |
| Claude API (Anthropic) | Copy generation, content decisions, image selection | Outbound |
| SamsaraGPT API | Account intel, Salesforce data, team lookup, product knowledge | Outbound |
| Airtable API | Read image bank, quotes, case studies, templates | Outbound read |
| Contentful Management API | Upload composited logo asset | Outbound write |
| growth-api.samsara-staging.com | Trigger Contentful site build, poll for completion | Outbound write + poll |

### Infrastructure as Code
AWS CDK (TypeScript) for all AWS resources. Deployed via CI/CD pipeline in Samsara's existing AWS account.

---

## 4. Pipeline Design

### Phase 1: Input Collection (Slack conversation)

**Inputs collected:**
- Account name (text message)
- Account plan (PDF file upload)
- Company logo (PNG file upload)
- Optional notes (text, skippable)
- Region and language: inferred from SamsaraGPT account lookup; user is asked only if ambiguous

**Slack file upload mechanics:**  
Slack delivers file uploads as `file_shared` events containing a file ID. The bot calls `files.info` with the bot token to retrieve the private download URL, downloads the file using the bot token in the Authorization header, and streams it directly to S3. Required Slack OAuth scopes: `files:read`, `chat:write`, `im:history`, `im:write`.

**Session management:**  
Each user may have at most one `active` session at a time. When a new request starts:
1. Lambda A checks DynamoDB for an existing session with `status: active` for this user.
2. If found, the existing session is marked `status: abandoned` and the user is notified: _"Starting a new request — your previous one has been cancelled."_
3. A new session record is created with a unique `job_id` (UUID), `status: active`, and a TTL of 24 hours.

**DynamoDB session record:**
```json
{
  "pk": "USER#U051G3MHCQ3",
  "sk": "SESSION#<job_id>",
  "job_id": "<uuid>",
  "status": "active",
  "step": "awaiting_account_name",
  "account_name": "CHS Transportation",
  "s3_pdf_key": "uploads/<job_id>/account-plan.pdf",
  "s3_logo_key": "uploads/<job_id>/logo.png",
  "notes": "Focus on trailer utilization",
  "slack_channel_id": "D051G3MHCQ3",
  "ttl": 1713300000
}
```

### Phase 2: Intelligence (parallel where possible)

**2a + 2b run in parallel:**

**2a. Account Plan Analysis**
- Download PDF from S3 using pre-signed URL
- Extract text (pdf-parse library)
- Claude API: summarize into structured account plan summary

**2b. Web Research + SamsaraGPT Query**
- SamsaraGPT API: `POST /query` with `{ account_name, query: "full account profile" }` → returns Salesforce data, company profile, account team, history, product usage
- Web research: **Tavily Search API** (`POST https://api.tavily.com/search`) used to retrieve public industry context, recent news, and company information. Claude synthesizes the results. Tavily credentials stored in Secrets Manager.
- SamsaraGPT fallback: if unavailable (non-2xx or timeout >30s), proceed with Tavily + Claude synthesis only; flag in Slack: _"⚠️ SamsaraGPT unavailable — using public research only. Team data will need to be confirmed."_

**SamsaraGPT API stub contract (to be confirmed with Samsara engineering):**
```typescript
// Request
POST /api/samsaragpt/query
Authorization: Bearer <token>
{
  account_name: string,
  query: string,
  context?: string
}

// Response
{
  response: string,          // Natural language answer
  sources: string[],         // Source references
  account_data?: {           // Structured if available
    industry: string,
    segment: string,
    region: string,
    account_team: { name: string, title: string, email: string }[],
    exec_sponsor?: { name: string, title: string }
  }
}
```

**2c. Company Report** (after 2a + 2b complete)
- Claude API: consolidate account plan summary + SamsaraGPT output + web research → single Company Report
- Stored in DynamoDB session record for use by all downstream steps

### Phase 3: Asset Resolution (parallel Step Functions branches)

All 6 sub-tasks run in parallel after the Company Report is ready:

**3a. Team Resolution**
- Extract account team from SamsaraGPT `account_data.account_team` response
- Person 1 = Slack initiator: resolve via Slack user profile email → match against SamsaraGPT org lookup
- If SamsaraGPT team data missing: the Step Functions state machine pauses using the **`waitForTaskToken` callback pattern**:
  1. Step Functions passes a `taskToken` to the Lambda handling this step
  2. Lambda stores the `taskToken` in DynamoDB keyed on `USER#<slack_user_id>`
  3. Lambda sends a Slack message: _"I couldn't find your exec sponsor automatically. Please reply with their full name."_
  4. When the user replies, Lambda A detects this is a mid-pipeline reply (session `status: active`, `step: awaiting_exec_sponsor`), retrieves the `taskToken` from DynamoDB, and calls `StepFunctions.sendTaskSuccess({ taskToken, output })` to resume the state machine
  5. The `WaitForTaskToken` state in the Step Functions ASL definition sets `HeartbeatSeconds: 600` (10 minutes). If no `sendTaskSuccess` is received within this window, Step Functions transitions to the error handler, which sends the user a Slack message and marks the session `failed`
  6. Lambda A distinguishes mid-pipeline replies from new requests by checking the DynamoDB session `step` field before any other routing

**3b. Hero Image Selection**
- Deterministic lookup: `industry + language → contentful_id`
- Source: Airtable `hero_images` table (10 records)
- No AI needed

**3c. Executive Quote Selection**
- Executive quotes are **text-only** — injected as raw copy into the JSON payload, not referenced as Contentful assets. No `contentful_id` needed.
- Claude API: given Company Report + 8 available quotes (with themes), select the most relevant one
- Source: Airtable `executive_quotes` table

**3d. Customer Quote Selection**
- Filter Airtable `quotes` table: `industry + segment + country` (all known from SamsaraGPT)
- Filter further: only records with a non-empty `contentful_id`
- Claude API: rank filtered results by relevance to company profile, select top result

**3e. Case Study Selection**
- SamsaraGPT API query: _"Which 3 Samsara case studies are most relevant for [account] in [industry]?"_
- Cross-reference returned company names against Airtable `case_studies` table to find records with valid Contentful IDs
- Fallback if SamsaraGPT unavailable: Claude API ranks all 52 case studies by industry + profile match
- Select 3 with valid `contentful_id_image`, `contentful_id_logo`, and `contentful_id_logo_hover`

**3f. Logo Compositing**
- Download company logo PNG from S3 using pre-signed URL
- Sharp (Node.js): composite Samsara wordmark SVG + company logo PNG into co-branded lockup
- **Pre-condition for Phase 8 (gated):** Output canvas dimensions and compositing rules (logo sizing, padding, separator style) must be confirmed from the Figma Make source (`imports/Frame1618874126.tsx`) before Phase 8 begins. This is a named gate in the delivery plan — Phase 8 cannot start until a Growth team member extracts and signs off on the spec. Placeholder values pending confirmation: `1200×400px canvas, Samsara logo left at 40% width, vertical separator, company logo right at 40% width, 40px padding`.
- **Fallback if gate not cleared before Phase 9:** If Figma dimensions are not confirmed before Phase 9 integration testing, the pipeline will use the placeholder dimensions and flag the logo upload step as `⚠️ unverified dimensions` in the Slack progress message. The rest of the pipeline proceeds normally so end-to-end testing is not fully blocked.
- Upload composited PNG to Contentful via Management API (`POST /spaces/{spaceId}/assets`)
- Process asset in Contentful (trigger processing, poll `GET /assets/{id}` for `processed` status, up to 30s with 3 retries at 10s intervals)
- Store returned Contentful Asset ID in DynamoDB session

### Phase 4: Section Copy Generation (sequential)

Processed one section at a time, in order, to avoid shared-resource conflicts and enable logical dependency ordering.

For each of 9 sections:
1. **SamsaraGPT question**: Claude API drafts a targeted product question based on Company Report + section copy instructions + industry
2. **SamsaraGPT query**: send question to SamsaraGPT API; fallback to Claude if unavailable
3. **Copy generation**: Claude API → Company Report + SamsaraGPT response + copy instructions + writing guidelines + language → final markdown copy
4. **JSON formatting**: Claude API reads markdown and outputs a structured JSON object matching the section's schema (stored in `section_templates.json_schema` in Airtable)

**Example JSON schemas for two sections:**

```jsonc
// Hero section
{
  "order": 1,
  "name": "Hero",
  "section": "Hero",
  "modular_row_id": "<from section_templates>",
  "content": {
    "website_copy": {
      "Hero_Tagline": "string",
      "CTA_Text": "string",
      "CTA_URL": "string"
    },
    "image_ids": {
      "position_1": { "content": "<hero_image_contentful_id>" },
      "position_2": { "content": "<samsara_x_logo_contentful_id>" }
    }
  }
}

// Features section
{
  "order": 4,
  "name": "Features",
  "section": "Features",
  "modular_row_id": "<from section_templates>",
  "content": {
    "website_copy": {
      "Features_Carousel_Title": "string",
      "Features_Slide_1_Label": "string",
      "Features_Slide_1_Title": "string",
      "Features_Slide_1_Description": "string",
      "Features_Slide_2_Label": "string",
      "Features_Slide_2_Title": "string",
      "Features_Slide_2_Description": "string",
      "Features_Slide_3_Label": "string",
      "Features_Slide_3_Title": "string",
      "Features_Slide_3_Description": "string",
      "Features_Slide_4_Label": "string",
      "Features_Slide_4_Title": "string",
      "Features_Slide_4_Description": "string"
    },
    "image_ids": {
      "position_1": { "media": "<contentful_id>" },
      "position_2": { "media": "<contentful_id>" },
      "position_3": { "media": "<contentful_id>" },
      "position_4": { "media": "<contentful_id>" }
    }
  }
}
```

Full schemas for all 9 sections are stored in `section_templates.json_schema` in Airtable and loaded at runtime. The Innovation section always sends `"content": {}`.

**The 9 sections:**

| # | Section | Copy customization | Images needed |
|---|---|---|---|
| 1 | Hero | High — account-specific tagline | 2 (hero + logo) |
| 2 | Customer Quote | Low — data formatting | 1 (quote logo) |
| 3 | The Team | Medium — team member data | 0 (headshots resolved by Contentful agent by name) |
| 4 | Features | High — industry + audience tailored | 4 |
| 5 | Case Studies | Low — data formatting | 3×3 (image + logo + logo hover) |
| 6 | Change Management | Low — mostly fixed | 4 |
| 7 | Operational Efficiency | High — industry-specific | 4 |
| 8 | Innovation | None — fully static | 0 |
| 9 | Personas | High — role-specific | 0 |

### Phase 5: Image Selection (coordinated single-pass)

**Problem:** Parallel selection from a shared 215-image pool guarantees duplicates.

**Solution — single coordinated pass:**
1. Load all 215 images from Airtable: name, in_depth_description, contentful_id, weight, specificity score
2. Filter out records with empty `contentful_id` (6 records) → working pool of ~209
3. For each of 12 required image slots, in sequence (Features ×4, Change Management ×4, Operational Efficiency ×4):
   - Claude API: given section copy for this slot + descriptions of all remaining candidate images → select best match
   - Add selected image to in-memory exclusion set
   - Remove from candidate pool
4. After all 12 selected: batch-update `usage_count` in DynamoDB (not Airtable) using atomic increments (`ADD usage_count 1`)

**Why DynamoDB for usage tracking instead of Airtable:**  
Airtable has no atomic increment — concurrent writes produce last-write-wins corruption. Usage counts are soft scoring signals (not hard constraints), but they should be accurate. DynamoDB's `ADD` update expression is atomic and handles concurrent pipeline runs safely.

Airtable `image_bank` records remain the source of truth for image metadata; only `usage_count` is mirrored to DynamoDB.

### Phase 6: JSON Assembly + Build Trigger

1. Assemble full JSON payload from DynamoDB session (all collected IDs, copy, team data)
2. **Idempotency guard:** before calling the build API, check DynamoDB session for an existing `build_job_id`. If present (from a previous attempt), skip submission and go straight to polling.
3. `POST growth-api.samsara-staging.com/ai/contentful/builds` with assembled payload
4. Immediately write the returned `job_id` to DynamoDB session (`build_job_id` field) before beginning to poll. This ensures retries skip re-submission.
5. **Polling approach** (not webhooks): poll `GET /builds/{job_id}` every 15 seconds, up to 10 minutes maximum.
   - Response shape: `{ status: "pending" | "building" | "complete" | "failed", staging_url?: string, error?: string }`
   - On `complete`: return `staging_url` to user via Slack
   - On `failed`: return error message to user via Slack with instructions to retry
   - On timeout (10 min): notify user that the build is taking longer than expected and to check back

---

## 5. Data Layer

### New Airtable Base (clean slate)

The existing Airtable base (`appTpFVLZiUx9cPuL`) was designed for a different workflow and will not be reused. A new base will be created with a simplified schema optimized for programmatic read access.

**Tables:**

| Table | Key fields |
|---|---|
| `image_bank` | name, description, in_depth_description, contentful_id, batch, specificity |
| `quotes` | quote_text, company, industry, segment, country, contentful_id |
| `case_studies` | company, metric_title, metric_value, url, contentful_id_image, contentful_id_logo, contentful_id_logo_hover |
| `hero_images` | industry, language, contentful_id |
| `executive_quotes` | name, theme, quote_text *(text-only — no contentful_id needed)* |
| `section_templates` | section_name, copy_instructions, writing_guidelines, json_schema, modular_row_id_staging, modular_row_id_production |
| `requests` | account_name, requester_slack_id, status, staging_url, created_at, completed_at *(audit log)* |

### DynamoDB Tables

**`sessions`** — conversation and pipeline state  
PK: `USER#<slack_user_id>`, SK: `SESSION#<job_id>`  
Fields: `job_id`, `status` (active/completed/abandoned/failed), `step`, all collected inputs, all resolved asset IDs, `ttl`

**`allowlist`** — authorized users  
PK: `ALLOWLIST#users`, SK: `USER#<slack_user_id>`

**`image_usage`** — atomic usage tracking  
PK: `IMAGE#<airtable_record_id>`, fields: `usage_count` (atomically incremented)

---

## 6. Security

| Concern | Approach |
|---|---|
| Slack webhook verification | Every request validated against Slack signing secret before any processing |
| User authorization | Allowlist check in Lambda A before enqueuing any job |
| No third-party cloud | All compute inside Samsara's AWS account |
| File handling | PDFs and logos in private S3 bucket, 24h auto-delete lifecycle policy, accessed only via pre-signed URLs |
| Credentials | All API keys in AWS Secrets Manager — never in code or env vars |
| IAM | Per-Lambda least-privilege roles scoped to specific resources |
| Session state | DynamoDB records TTL'd; auto-expire after 24 hours |
| Slack OAuth scopes | Minimum required: `files:read`, `chat:write`, `im:history`, `im:write` |

---

## 7. Error Handling

| Failure | Behavior |
|---|---|
| SamsaraGPT unavailable | Fall back to Claude + web research; flag in Slack; ask user for exec sponsor if team data missing |
| SamsaraGPT team data missing | Slack message asks user to name exec sponsor; wait up to 10 min, then fail |
| Contentful upload fails | Retry 3× with exponential backoff; fail with specific error message |
| Build API fails | Return error to user with context to retry manually |
| Build API timeout (10 min) | Notify user; leave session open for manual follow-up |
| PDF parsing fails | Ask user to re-upload or paste key account details as text |
| Image bank fully exhausted | Reset usage counts in DynamoDB; log warning; continue |
| Duplicate session detected | Mark old session abandoned; notify user; start fresh |
| Unauthorized user | Reject with polite Slack message; no job enqueued |

---

## 8. Phased Delivery Plan

| Phase | Deliverable | Ends with | Gates |
|---|---|---|---|
| 1 | AWS CDK stack | All infrastructure provisioned in Samsara AWS account | — |
| 2 | Slack Bot | Lambda A + C, app config, auth check, webhook verified, bot responds to DM | — |
| 3 | Airtable new base | Schema created, data migrated from old base | — |
| 4 | Conversation Flow | Step Functions skeleton, state machine, input collection, session management | — |
| 5 | Intelligence Pipeline | Account plan analysis, Tavily research, SamsaraGPT stub, company report | — |
| 6 | Selection Algorithms | Hero image, quote, case studies, team, coordinated image picker | — |
| 7 | Copy Generation | Sequential 9-section copy gen with SamsaraGPT queries | — |
| **8** | **Logo Compositing** | **Sharp compositing, Contentful upload, asset ID returned** | **⛔ Blocked until Figma canvas dimensions confirmed by Growth team** |
| 9 | JSON Assembly + Build | Full payload, Samsara API call, polling, staging URL via Slack | — |
| 10 | Hardening | Error handling, retries, logging, allowlist admin, edge cases | — |

---

## 9. Out of Scope

- Multi-language support beyond English and Mexican Spanish (existing capability preserved, not extended)
- Production Contentful deployment (staging only)
- Self-service template management (section templates managed in Airtable)
- Analytics or reporting on microsite performance
- Slack channels or group DMs — bot operates in 1:1 DMs only
