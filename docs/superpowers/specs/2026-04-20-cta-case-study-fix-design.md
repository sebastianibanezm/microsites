# CTA Selection + Case Study Image IDs + Payload Format Fixes — Design Spec

**Date:** 2026-04-20
**Author:** Sebastian Ibanez
**Status:** Approved

---

## Problem

Three gaps exist between the pipeline's current JSON output and the format the Build API expects:

1. **CTA missing**: The Hero section's `website_copy` must include `CTA_Text` and `CTA_URL`, selected from an Airtable CTA library. The pipeline has no CTA selection step.
2. **Case study image IDs missing**: The Case Studies section's `image_ids` (position_1/2/3 with `image`, `logo`, `logoHover` keys) are never populated. The contentful IDs exist on the selected `CaseStudy` objects in JobContext but are never written to the payload.
3. **Payload format errors**: Three additional format mismatches discovered against the confirmed example output:
   - Customer Quote `image_ids` uses key `content` — should be `media`
   - Innovation `content` is `{}` — should be `{ website_copy: {} }`
   - Case Studies emitted at order 5 and Personas at order 9 — correct output skips order 5, emits Case Studies at order 9, no Personas

---

## Solution

### Part 1: CTA Selection step

A new pipeline step `cta-selection.ts` runs in the Step 3 parallel group (alongside hero_image, exec_quote, etc.). It:

1. Fetches all records from the Airtable `CTA` table (`tblOO4uMsKOxhbLvS`) — each record has `Name` (display text) and `URL` fields. Records with blank `Name` or `URL` are filtered out before the Claude call; if no valid CTAs remain after filtering, the step throws.
2. Calls Claude with `ctx.account_name` (already on `JobContext` as a required `string` field) and `(ctx.company_report as CompanyReport).company_summary` (cast needed — `company_report` is typed `unknown` on `JobContext`). Uses the summary field rather than the full report to stay within a reasonable token budget.
3. Parses Claude's response: strip any surrounding markdown code fences (` ```json ... ``` ` or ` ``` ... ``` `) before calling `JSON.parse`. Throw with a descriptive message if parsing fails after stripping.
4. Returns `Partial<JobContext>` `{ cta_text, cta_url }` — same return pattern as every other step — which the runner merges into `ctx` via `Object.assign`.

`cta_text` and `cta_url` flow through `runBuildTrigger` → `assemblePayload` → Hero `website_copy`.

### Part 2: Payload assembler fixes

All output format fixes are in `payload-assembler.ts` (shared Lambda package). The `order` field on each emitted section is the literal integer value in the Build API payload — it controls page section ordering.

**SECTION_MANIFEST change** (`section-generator.ts`): Remove the Personas entry. The manifest becomes 8 sections (Hero, Customer Quote, The Team, Features, Case Studies, Change Management, Operational Efficiency, Innovation). Case Studies copy generation is unaffected — `generateSection` for Case Studies is `dataOnly: true` and calls `buildDataCopy` which formats `case_studies[0-2]` text into `website_copy` fields. The copy is fully generated; only the assembler output order changes.

**`build-trigger.ts` change**: The `sessionLike` object is an inline object literal (typed `Record<string, unknown>` by the assembler parameter). Add `cta_text: ctx.cta_text` and `cta_url: ctx.cta_url` to it. The object currently contains `account_name`, `generated_sections`, `section_images`, `logo_asset_id`, `hero_image_contentful_id`, `exec_quote_contentful_id`, `exec_quote_text`, `customer_quote_contentful_id`, `case_studies`, and `company_report`. No type definition file needs updating — `sessionLike` is not a named type.

**Assembler changes:**
- Length check: `!== 9` → `!== 8`
- Hero: spread `{ CTA_Text: session.cta_text, CTA_URL: session.cta_url }` into `website_copy`. Guard: if `session.cta_text` is undefined (defensive — normal path always has values since step throws on failure; this guard exists as a forward-compatibility safety net), CTA fields are omitted rather than crashing.
- Customer Quote `image_ids.position_1`: key changed from `content` to `media`
- Case Studies: **not** emitted at order 5. Emitted at order 9 using `generatedSections[4]` with `image_ids` built from `session.case_studies`.
- Innovation: `content` changed from `{}` to `{ website_copy: {} }`
- Personas entry: removed entirely

---

## Architecture

```
POST /api/run
  └─ runner.ts
       ├─ Step 1 [parallel]: accountPlanAnalysis, webResearch
       ├─ Step 2: companyReport
       ├─ Step 3 [parallel]: heroImage, execQuote, customerQuote,
       │                      caseStudies, logoCompositing, ctaSelection (NEW)
       ├─ Step 4: copyGeneration
       ├─ Step 5: imageSelection
       └─ Step 6: buildTrigger
                    └─ assemblePayload (fixed format)
```

---

## Data Flow

### JobContext additions

`JobContext` is defined directly in `vibes/microsite-pipeline/src/server/pipeline/runner.ts` (not in a shared package). Add to that interface:

```typescript
interface JobContext {
  // ... existing required fields include: job_id, account_name, exec_sponsor, pdf_path, logo_path ...
  // ... existing optional fields unchanged ...
  cta_text?: string;   // new — selected CTA display text
  cta_url?: string;    // new — selected CTA URL
}
```

**Invariant**: `cta_text` and `cta_url` are always set together or both absent. The CTA step either returns both (success) or throws (failure — job fails). There is no partial success state.

`ctx.account_name` is a required `string` already on `JobContext` — no new field needed for it.
`ctx.company_report` is typed `unknown` on `JobContext` — cast to `CompanyReport` when accessing `.company_summary`.

### `runCtaSelection` function signature
```typescript
export async function runCtaSelection(ctx: JobContext): Promise<Partial<JobContext>> {
  // fetch CTAs, filter blanks, call Claude, strip fences, JSON.parse, return { cta_text, cta_url }
}
```
Runner adds it to Step 3 `Promise.all` identically to other steps:
```typescript
step(ctx, 'cta_selection', () => runCtaSelection(ctx))
```

### CTA step inputs/outputs
- **Input**: `ctx.account_name` (string), `(ctx.company_report as CompanyReport).company_summary` (string)
- **Output**: `{ cta_text: string, cta_url: string }` — both fields always present on success, never partial
- **Airtable table**: `tblOO4uMsKOxhbLvS` (CTA table). Base ID from `process.env.AIRTABLE_BASE_ID` (already set as env var in vibe config — same env var used by all other Airtable calls in the pipeline).
- **Airtable fields read**: `Name` (CTA text), `URL`

### Assembler index mapping (8 sections, post-Personas removal)

SECTION_MANIFEST indices after removing Personas:
```
[0] Hero
[1] Customer Quote
[2] The Team
[3] Features
[4] Case Studies       ← generated at index 4; output deferred to payload order 9
[5] Change Management
[6] Operational Efficiency
[7] Innovation
```

Assembler emits (order = literal `order` integer in Build API payload):

| generatedSections index | Payload order | Section name | Notes |
|---|---|---|---|
| [0] | 1 | Hero | + CTA merge + image_ids (hero, logo) |
| [1] | 2 | Customer Quote | + image_ids.position_1.**media** |
| [2] | 3 | The Team | website_copy only |
| [3] | 4 | Features | + image_ids.position_1-4.media |
| — | *(5 skipped)* | — | The Build API accepts non-contiguous order values. Order 5 is intentionally absent — the API schema has no section at position 5 in the current page template. |
| [5] | 6 | Change Management | + image_ids.position_1-4.media |
| [6] | 7 | Operational Efficiency | + image_ids.position_1-4.media |
| [7] | 8 | Innovation | content: { website_copy: {} } |
| [4] | 9 | Case Studies | **emitted last** — + image_ids.position_1-3 |

Index [4] (Case Studies) is deliberately emitted last at payload order 9, not in array-index sequence. The Build API uses the `order` integer for page layout, not the array position.

### Case Studies image_ids structure

`CaseStudy` type (from `@samsara-microsite/shared`) confirmed field names:
- `contentful_id_image`
- `contentful_id_logo`
- `contentful_id_logo_hover`

```typescript
image_ids: {
  position_1: {
    image: case_studies[0].contentful_id_image,
    logo: case_studies[0].contentful_id_logo,
    logoHover: case_studies[0].contentful_id_logo_hover,
  },
  position_2: { ...case_studies[1]... },
  position_3: { ...case_studies[2]... },
}
```

If `session.case_studies` has fewer than 3 entries, only emit the positions that exist. If `session.case_studies` is missing entirely, emit the Case Studies section without an `image_ids` key.

---

## CTA Selection — Anthropic Prompt

Template (interpolate values at runtime — `{account_name}` = `ctx.account_name`, `{company_summary}` = `(ctx.company_report as CompanyReport).company_summary`, `{cta_list}` = CTAs formatted as `Name | URL` per line):

```
You are selecting a Call to Action for a microsite targeting {account_name}.

Company summary:
{company_summary}

Available CTAs (Name | URL):
{cta_list}

Select the single most appropriate CTA for this account. Respond with valid JSON only:
{"cta_text": "...", "cta_url": "..."}
```

Response parsing — extract the first JSON object to handle any surrounding prose or fences:
```typescript
const raw = response.content[0].text;
const match = raw.match(/\{[\s\S]*\}/);
if (!match) throw new Error('failed to parse CTA response: no JSON object found');
const { cta_text, cta_url } = JSON.parse(match[0]);
```

---

## Error Handling

| Scenario | Behavior |
|---|---|
| CTA table empty or Airtable fetch fails | Throw — runner catches, job fails as `cta_selection: <message>` |
| All CTA records have blank Name or URL | Throw `no valid CTAs found after filtering blank fields` |
| Anthropic returns unparseable JSON (after fence stripping) | Throw `failed to parse CTA response: <parse error>` |
| `session.cta_text` undefined in assembler | Omit CTA fields from Hero `website_copy` (defensive — normal execution always has values) |
| `session.case_studies` has < 3 entries | Emit only positions that exist in `image_ids` |
| `session.case_studies` missing entirely | Emit Case Studies section without `image_ids` key |

---

## Testing

### `cta-selection.ts` (unit)
- Mock Airtable returning 3 CTA records; mock Anthropic returning valid JSON → assert `{ cta_text, cta_url }` match expected values
- Mock Anthropic returning JSON wrapped in markdown fences → assert successfully parsed
- Mock Anthropic returning malformed JSON → assert throws
- Mock Airtable returning records where one has blank URL → assert blank record filtered; valid CTAs still passed to Claude
- Mock Airtable returning only blank records → assert throws `no valid CTAs found`

### `payload-assembler.ts` (unit — update existing tests)
- Assert Hero `website_copy` contains `CTA_Text` and `CTA_URL` from session
- Assert Hero with both `session.cta_text` and `session.cta_url` undefined → `website_copy` does not contain `CTA_Text`/`CTA_URL` keys (invariant: both are always absent together — the step either succeeds with both or throws)
- Assert Customer Quote `image_ids.position_1` uses key `media` (not `content`)
- Assert Innovation `content` equals `{ website_copy: {} }`
- Assert output array has no section with `order: 5`
- Assert output array has section with `order: 9`, `name: "Case Studies"`, with correct `image_ids` structure
- Assert no section with `name: "Personas"` in output
- Assert `case_studies` with 2 entries → `image_ids` has only `position_1` and `position_2`
- Assert `case_studies` undefined/missing → Case Studies section has no `image_ids` key

### `runner.ts` (unit)
- Assert `runCtaSelection` is called in Step 3 parallel
- Assert `cta_text` and `cta_url` are merged into JobContext after Step 3

### Regression
- All 38 existing tests must continue to pass

---

## Files Changed

| File | Change |
|---|---|
| `vibes/microsite-pipeline/src/server/pipeline/steps/cta-selection.ts` | **New** — Airtable fetch + Claude select |
| `vibes/microsite-pipeline/src/server/pipeline/runner.ts` | Add `cta_text?/cta_url?` to JobContext; add `runCtaSelection` to Step 3 parallel |
| `vibes/microsite-pipeline/src/server/pipeline/steps/build-trigger.ts` | Add `cta_text`, `cta_url` to sessionLike object |
| `packages/lambdas/pipeline/copy-generation/src/section-generator.ts` | Remove Personas from SECTION_MANIFEST (8 sections) |
| `packages/lambdas/pipeline/build-trigger/src/payload-assembler.ts` | Fix Hero CTA, Customer Quote key, Innovation content, Case Studies order+image_ids, remove Personas, length check 9→8 |

---

## Out of Scope

- CTA fallback/default if Claude fails (v1: throw and fail the job)
- UI for CTA preview
- Changing CTA per section (Hero only)
