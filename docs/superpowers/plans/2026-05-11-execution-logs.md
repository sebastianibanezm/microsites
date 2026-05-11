# Execution Logs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a detailed execution log panel to the microsite pipeline dashboard — a second panel that opens alongside the step drawer, showing all log entries grouped by step with a download button, backed by rich per-step instrumentation throughout the pipeline.

**Architecture:** A `StepLogger` type (exported from `log-store.ts`) is threaded through the `step()` wrapper in `runner.ts` and into each step function and library client as an explicit parameter — not on `JobContext` — to avoid race conditions with parallel steps each needing their own step-scoped logger. Library clients receive `log?` as an optional trailing param. The frontend gains a new `LogPanel` component that polls `/api/logs/:jobId` every 3 s, groups entries by step, and renders them without truncation; `JobDrawer` gains a "Logs →" button, and `App.tsx` wires the open/close state. Note: `getLogs`, `LogEntry`, and `JobStatus` already exist in `src/client/api.ts` — no changes needed there.

**Tech Stack:** TypeScript, React, Jest/Testing Library, existing Express API, in-memory log-store.

---

## File Map

**Modified — backend:**
- `src/server/pipeline/log-store.ts` — export `StepLogger` type, bump `MAX_ENTRIES` to 2000
- `src/server/pipeline/runner.ts` — thread `StepLogger` through `step()`, update all call sites
- `src/lib/intelligence/plan-analyzer.ts` — accept `log?`, emit Claude call entries
- `src/lib/intelligence/report-synthesizer.ts` — accept `log?`, emit Claude call entries
- `src/lib/intelligence/samsaragpt-client.ts` — accept `log?`, emit request/response entries
- `src/lib/intelligence/tavily-client.ts` — accept `log?`, emit search/result entries
- `src/lib/assets/contentful-uploader.ts` — accept `log?`, emit upload/process entries
- `src/lib/assets/logo-compositor.ts` — accept `log?`, emit composite entry
- `src/lib/build/build-api-client.ts` — accept `log?`, emit submit/poll entries
- `src/lib/shared/airtable-client.ts` — accept `log?` on read functions, emit table + result count entries
- `src/lib/shared/slack-client.ts` — accept `log?` on send functions, emit channel + message entries
- `src/server/pipeline/steps/account-plan-analysis.ts` — emit PDF + analysis entries
- `src/server/pipeline/steps/web-research.ts` — emit search + SamsaraGPT entries
- `src/server/pipeline/steps/company-report.ts` — emit synthesis entries
- `src/server/pipeline/steps/hero-image.ts` — emit lookup entry
- `src/server/pipeline/steps/exec-quote.ts` — emit quote count + selection entries
- `src/server/pipeline/steps/customer-quote.ts` — emit lookup entry
- `src/server/pipeline/steps/case-studies.ts` — emit count entry
- `src/server/pipeline/steps/logo-compositing.ts` — emit composite + upload entries
- `src/server/pipeline/steps/cta-selection.ts` — emit selection entry
- `src/server/pipeline/steps/copy-generation.ts` — emit per-section progress entries
- `src/server/pipeline/steps/image-selection.ts` — emit per-slot selection entries
- `src/server/pipeline/steps/build-trigger.ts` — emit submit + poll entries

**Modified — frontend:**
- `src/client/components/JobDrawer.tsx` — add `onToggleLogs` prop, "Logs →" button in header
- `src/client/App.tsx` — add `logPanelOpen` state, render `LogPanel`, adjust margin

**Created:**
- `src/client/components/LogPanel.tsx` — log panel component

All paths are relative to `vibes/microsite-pipeline/`.

---

### Task 1: StepLogger type + log-store + runner wiring

**Files:**
- Modify: `src/server/pipeline/log-store.ts`
- Modify: `src/server/pipeline/runner.ts`
- Modify: `src/server/__tests__/runner.test.ts`

- [ ] **Step 1: Write a failing test verifying ctx.log is passed to step functions**

Add to `src/server/__tests__/runner.test.ts`:

```ts
it('passes a log function to each step function', async () => {
  const { runAccountPlanAnalysis } = require('../pipeline/steps/account-plan-analysis');
  let receivedLog: unknown;
  runAccountPlanAnalysis.mockImplementationOnce(async (_ctx: unknown, log: unknown) => {
    receivedLog = log;
    return { account_plan_summary: { account_name: 'Acme' } };
  });
  await runPipeline({ ...BASE_CONTEXT });
  expect(typeof receivedLog).toBe('function');
});

it('log function writes to log-store with correct step name', async () => {
  const { runAccountPlanAnalysis } = require('../pipeline/steps/account-plan-analysis');
  runAccountPlanAnalysis.mockImplementationOnce(async (_ctx: unknown, log: (level: string, msg: string) => void) => {
    log('info', 'reading pdf bytes');
    return { account_plan_summary: { account_name: 'Acme' } };
  });
  clearLogs();
  await runPipeline({ ...BASE_CONTEXT });
  const logs = getLogs('j1');
  const entry = logs.find(l => l.message === 'reading pdf bytes');
  expect(entry).toBeDefined();
  expect(entry?.step).toBe('account_plan_analysis');
  expect(entry?.level).toBe('info');
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
cd vibes/microsite-pipeline && npx jest runner.test --no-coverage 2>&1 | tail -20
```

Expected: FAIL — `receivedLog` is undefined, second test log entry not found.

- [ ] **Step 3: Export StepLogger from log-store and bump MAX_ENTRIES**

In `src/server/pipeline/log-store.ts`:

```ts
export type LogLevel = 'info' | 'success' | 'warn' | 'error';

export interface LogEntry {
  step: string;
  timestamp: string;
  message: string;
  level: LogLevel;
}

export type StepLogger = (level: LogLevel, message: string) => void;

const MAX_ENTRIES = 2000;
const store = new Map<string, LogEntry[]>();

export function appendLog(jobId: string, entry: LogEntry): void {
  const entries = store.get(jobId) ?? [];
  entries.push(entry);
  if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
  store.set(jobId, entries);
}

export function getLogs(jobId: string): LogEntry[] {
  return [...(store.get(jobId) ?? [])];
}

export function clearLogs(): void {
  store.clear();
}
```

- [ ] **Step 4: Update runner.ts to thread StepLogger through step()**

> **Note:** The plan threads `log` as an explicit second parameter to step functions rather than storing it on `JobContext` (as the spec describes). This is intentional — parallel steps share the same `ctx` object, and mutating `ctx.log` mid-run would cause a race condition where one step's logger overwrites another's. The parameter approach keeps each step's logger correctly scoped regardless of concurrency.

Replace the `step()` function and update all call sites in `src/server/pipeline/runner.ts`:

```ts
import { appendLog, StepLogger } from './log-store';

async function step<T>(ctx: JobContext, stepName: string, fn: (log: StepLogger) => Promise<T>): Promise<T> {
  const log: StepLogger = (level, message) =>
    appendLog(ctx.job_id, { step: stepName, timestamp: new Date().toISOString(), message, level });
  await updateJob(ctx.job_id, { current_step: stepName });
  log('info', `Starting ${stepName}`);
  try {
    const result = await fn(log);
    log('success', `Completed ${stepName}`);
    return result;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    log('error', msg);
    throw err;
  }
}
```

Update all `step()` call sites to pass `log` to step functions:

```ts
const [intelligenceA, intelligenceB] = await Promise.all([
  step(ctx, 'account_plan_analysis', (log) => runAccountPlanAnalysis(ctx, log)),
  step(ctx, 'web_research', (log) => runWebResearch(ctx, log)),
]);
// ...
Object.assign(ctx, await step(ctx, 'company_report', (log) => runCompanyReport(ctx, log)));

const assetResults = await Promise.all([
  step(ctx, 'hero_image', (log) => runHeroImage(ctx, log)),
  step(ctx, 'exec_quote', (log) => runExecQuote(ctx, log)),
  step(ctx, 'customer_quote', (log) => runCustomerQuote(ctx, log)),
  step(ctx, 'case_studies', (log) => runCaseStudies(ctx, log)),
  step(ctx, 'logo_compositing', (log) => runLogoCompositing(ctx, log)),
  step(ctx, 'cta_selection', (log) => runCtaSelection(ctx, log)),
]);

Object.assign(ctx, await step(ctx, 'copy_generation', (log) => runCopyGeneration(ctx, log)));
Object.assign(ctx, await step(ctx, 'image_selection', (log) => runImageSelection(ctx, log)));
Object.assign(ctx, await step(ctx, 'build_trigger', (log) => runBuildTrigger(ctx, log)));
```

Also update **all 12** step function signatures to accept `_log: StepLogger` (unused for now — steps are instrumented in Task 3). Add `import type { StepLogger } from '../log-store';` to each:

```ts
// account-plan-analysis.ts
export async function runAccountPlanAnalysis(ctx: JobContext, _log: StepLogger): Promise<Partial<JobContext>>

// web-research.ts
export async function runWebResearch(ctx: JobContext, _log: StepLogger): Promise<Partial<JobContext>>

// company-report.ts
export async function runCompanyReport(ctx: JobContext, _log: StepLogger): Promise<Partial<JobContext>>

// hero-image.ts
export async function runHeroImage(ctx: JobContext, _log: StepLogger): Promise<Partial<JobContext>>

// exec-quote.ts
export async function runExecQuote(ctx: JobContext, _log: StepLogger): Promise<Partial<JobContext>>

// customer-quote.ts
export async function runCustomerQuote(ctx: JobContext, _log: StepLogger): Promise<Partial<JobContext>>

// case-studies.ts
export async function runCaseStudies(ctx: JobContext, _log: StepLogger): Promise<Partial<JobContext>>

// logo-compositing.ts
export async function runLogoCompositing(ctx: JobContext, _log: StepLogger): Promise<Partial<JobContext>>

// cta-selection.ts
export async function runCtaSelection(ctx: JobContext, _log: StepLogger): Promise<Partial<JobContext>>

// copy-generation.ts
export async function runCopyGeneration(ctx: JobContext, _log: StepLogger): Promise<Partial<JobContext>>

// image-selection.ts
export async function runImageSelection(ctx: JobContext, _log: StepLogger): Promise<Partial<JobContext>>

// build-trigger.ts
export async function runBuildTrigger(ctx: JobContext, _log: StepLogger): Promise<Partial<JobContext>>
```

- [ ] **Step 5: Run tests to verify they pass**

```bash
cd vibes/microsite-pipeline && npx jest runner.test --no-coverage 2>&1 | tail -20
```

Expected: All existing tests + new tests PASS.

- [ ] **Step 6: Commit**

```bash
git add vibes/microsite-pipeline/src/server/pipeline/log-store.ts \
        vibes/microsite-pipeline/src/server/pipeline/runner.ts \
        vibes/microsite-pipeline/src/server/pipeline/steps/*.ts \
        vibes/microsite-pipeline/src/server/__tests__/runner.test.ts
git commit -m "feat(logs): export StepLogger, thread log fn through runner step wrapper"
```

---

### Task 2: Library client instrumentation

**Files:**
- Modify: `src/lib/intelligence/plan-analyzer.ts`
- Modify: `src/lib/intelligence/report-synthesizer.ts`
- Modify: `src/lib/intelligence/samsaragpt-client.ts`
- Modify: `src/lib/intelligence/tavily-client.ts`
- Modify: `src/lib/assets/contentful-uploader.ts`
- Modify: `src/lib/assets/logo-compositor.ts`
- Modify: `src/lib/build/build-api-client.ts`

No test files for these clients exist — add a minimal one for tavily (the simplest client, easy to verify log emission).

- [ ] **Step 1: Write a failing test for tavily-client log emission**

Create `src/server/__tests__/steps/tavily-log.test.ts`:

```ts
import { searchTavily } from '../../../lib/intelligence/tavily-client';

jest.mock('https', () => {
  const EventEmitter = require('events');
  return {
    request: (_opts: unknown, cb: (res: unknown) => void) => {
      const res = new EventEmitter();
      (res as any).statusCode = 200;
      cb(res);
      res.emit('data', Buffer.from(JSON.stringify({ results: [{ title: 'T', url: 'u', content: 'c' }] })));
      res.emit('end');
      const req = new EventEmitter();
      req.write = jest.fn();
      req.end = jest.fn();
      return req;
    },
  };
});

it('calls log with search query and result count when log is provided', async () => {
  const log = jest.fn();
  await searchTavily('Acme Corp', 'fake-key', log);
  expect(log).toHaveBeenCalledWith('info', expect.stringContaining('Acme Corp'));
  expect(log).toHaveBeenCalledWith('info', expect.stringContaining('1 result'));
});

it('does not throw when log is omitted', async () => {
  await expect(searchTavily('Acme Corp', 'fake-key')).resolves.toBeDefined();
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
cd vibes/microsite-pipeline && npx jest tavily-log --no-coverage 2>&1 | tail -20
```

Expected: FAIL — `log` mock not called.

- [ ] **Step 3: Instrument tavily-client.ts**

```ts
import type { StepLogger } from '../../server/pipeline/log-store';
import type { TavilySearchResult } from '@samsara-microsite/shared';
import * as https from 'https';

export async function searchTavily(
  companyName: string,
  apiKey: string,
  log?: StepLogger
): Promise<TavilySearchResult[]> {
  const query = `${companyName} industry news fleet management`;
  log?.('info', `Tavily search: "${query}"`);
  const requestBody = JSON.stringify({ query, max_results: 5, search_depth: 'advanced' });

  const data = await httpsPost('api.tavily.com', '/search', {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${apiKey}`,
    'Content-Length': Buffer.byteLength(requestBody).toString(),
  }, requestBody);

  const parsed = JSON.parse(data) as { results: TavilySearchResult[] };
  log?.('info', `Tavily returned ${parsed.results.length} result${parsed.results.length === 1 ? '' : 's'}`);
  return parsed.results;
}
// httpsPost unchanged
```

- [ ] **Step 4: Instrument plan-analyzer.ts**

```ts
import type { StepLogger } from '../../server/pipeline/log-store';

export async function analyzePlan(
  pdfText: string,
  accountName: string,
  log?: StepLogger
): Promise<AccountPlanSummary> {
  log?.('info', `Analyzing account plan for "${accountName}" (${pdfText.length} chars)`);
  log?.('info', 'Calling Claude claude-sonnet-4-5 for plan extraction');
  const response = await client.messages.create({ /* unchanged */ });
  const text = response.content[0].type === 'text' ? response.content[0].text : '';
  log?.('info', 'Plan analysis complete');
  return JSON.parse(text) as AccountPlanSummary;
}
```

- [ ] **Step 5: Instrument report-synthesizer.ts**

```ts
import type { StepLogger } from '../../server/pipeline/log-store';

export async function synthesizeReport(
  accountPlan: AccountPlanSummary,
  samsaragpt: SamsaraGPTResponse | null,
  webResearchSummary: string,
  samsaragptAvailable: boolean,
  log?: StepLogger
): Promise<CompanyReport> {
  const language = inferLanguage(accountPlan.region);
  log?.('info', `Synthesizing company report — language: ${language}, SamsaraGPT: ${samsaragptAvailable ? 'available' : 'unavailable'}`);
  log?.('info', 'Calling Claude claude-sonnet-4-5 for report synthesis');
  const response = await client.messages.create({ /* unchanged */ });
  const text = response.content[0].type === 'text' ? response.content[0].text : '';
  log?.('info', 'Report synthesis complete');
  return JSON.parse(text) as CompanyReport;
}
```

- [ ] **Step 6: Instrument samsaragpt-client.ts (intelligence)**

```ts
import type { StepLogger } from '../../server/pipeline/log-store';

export async function querySamsaraGPT(
  accountName: string,
  query: string,
  apiToken: string,
  apiUrl: string,
  log?: StepLogger
): Promise<SamsaraGPTResult> {
  if (process.env.SAMSARAGPT_STUB === 'true') {
    log?.('warn', 'SamsaraGPT stub mode — using fixture response');
    return STUB_RESPONSE;
  }
  log?.('info', `Querying SamsaraGPT for "${accountName}"`);
  const requestBody = JSON.stringify({ account_name: accountName, query });
  const parsedUrl = new URL(apiUrl);
  try {
    const data = await httpsPost(parsedUrl.hostname, '/api/samsaragpt/query', {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiToken}`,
      'Content-Length': Buffer.byteLength(requestBody).toString(),
    }, requestBody);
    log?.('info', 'SamsaraGPT responded successfully');
    return JSON.parse(data) as SamsaraGPTResponse;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    log?.('warn', `SamsaraGPT unavailable: ${message}`);
    console.warn(`SamsaraGPT unavailable: ${message}`);
    return { samsaragpt_available: false };
  }
}
```

- [ ] **Step 7: Instrument contentful-uploader.ts**

Add `log?: StepLogger` to `uploadToContentful` signature. Emit:
- `log?.('info', \`Uploading "${fileName}" to Contentful (${pngBuffer.length} bytes)\`)`  — before Step 1
- `log?.('info', \`Asset created — id: ${assetId}\`)` — after Step 2
- `log?.('info', 'Processing asset…')` — before Step 4 poll loop
- `log?.('info', \`Asset processed — id: ${assetId}\`)` — on success

- [ ] **Step 8: Instrument logo-compositor.ts**

Add `log?: StepLogger` to the main composite function. Emit:
- `log?.('info', 'Compositing Samsara + company logo')` — at start
- `log?.('info', \`Composite PNG ready (${result.length} bytes)\`)` — at end

Check the actual export name first: `head -20 vibes/microsite-pipeline/src/lib/assets/logo-compositor.ts`

- [ ] **Step 9: Instrument build-api-client.ts**

Add `log?: StepLogger` to `runBuildWithPolling`. Emit:
- `log?.('info', 'Submitting build payload to Growth API')` — before `submitBuild`
- `log?.('info', \`Build job created — id: ${buildJobId}\`)` — after `submitBuild`
- `log?.('info', \`Polling build status (attempt ${attempt}/${MAX_POLLS})\`)` — each poll loop iteration
- `log?.('info', \`Build complete — staging URL: ${result.staging_url}\`)` — on success
- `log?.('error', \`Build failed: ${result.error}\`)` — on failure

- [ ] **Step 10: Instrument airtable-client.ts**

Add `log?: StepLogger` to the functions called during pipeline runs: `getImageBank`, `getQuotes`, `getCaseStudies`, `getHeroImage`, `getExecutiveQuotes`, `getSectionTemplates`. Emit before and after each `fetchAll` call:

```ts
import type { StepLogger } from '../../server/pipeline/log-store';

export async function getImageBank(log?: StepLogger): Promise<ImageBankRecord[]> {
  log?.('info', 'Fetching image bank from Airtable');
  const base = await getClient();
  const records = await fetchAll(base, 'image_bank', { sort: [{ field: 'specificity', direction: 'desc' }] });
  const results = records.filter(/* unchanged */).map(/* unchanged */);
  log?.('info', `Image bank loaded — ${results.length} images`);
  return results;
}
// Apply same pattern to getQuotes, getCaseStudies, getHeroImage, getExecutiveQuotes, getSectionTemplates
```

The step functions that call these (e.g. `runImageSelection`, `runExecQuote`, `runCaseStudies`) pass `log` through when calling the airtable functions in Task 3.

- [ ] **Step 11: Instrument slack-client.ts**

```ts
import type { StepLogger } from '../../server/pipeline/log-store';

export async function sendDM(channelId: string, text: string, log?: StepLogger): Promise<void> {
  log?.('info', `Sending Slack DM to ${channelId}`);
  const client = await getClient();
  await client.chat.postMessage({ channel: channelId, text });
  log?.('info', 'Slack DM sent');
}

export async function sendProgressUpdate(channelId: string, emoji: string, message: string, log?: StepLogger): Promise<void> {
  await sendDM(channelId, `${emoji} ${message}`, log);
}
```

- [ ] **Step 12: Run all tests to verify passing**

```bash
cd vibes/microsite-pipeline && npx jest --no-coverage 2>&1 | tail -20
```

Expected: All tests pass.

- [ ] **Step 13: Commit**

```bash
git add vibes/microsite-pipeline/src/lib/
git commit -m "feat(logs): instrument library clients with optional StepLogger param"
```

---

### Task 3: Step function instrumentation

**Files:** All 12 step files in `src/server/pipeline/steps/`.

Each step already has `_log: StepLogger` in its signature from Task 1. Rename to `log` and add calls.

- [ ] **Step 1: Instrument account-plan-analysis.ts**

```ts
import type { StepLogger } from '../log-store';
import { analyzePlan } from '../../../lib/intelligence/plan-analyzer';

export async function runAccountPlanAnalysis(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  const pdfBuffer = await fs.readFile(ctx.pdf_path);
  log('info', `PDF loaded — ${(pdfBuffer.length / 1024).toFixed(0)} KB`);
  const { text } = await pdfParse(pdfBuffer);
  log('info', `PDF text extracted — ${text.length} chars`);
  const account_plan_summary = await analyzePlan(text, ctx.account_name, log);
  return { account_plan_summary };
}
```

- [ ] **Step 2: Instrument web-research.ts**

```ts
export async function runWebResearch(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  const tavilyKey = process.env.TAVILY_API_KEY!;
  const tavilyResults = await searchTavily(ctx.account_name, tavilyKey, log);

  const web_research_summary = tavilyResults.length === 0
    ? `No public web research results found for ${ctx.account_name}.`
    : tavilyResults.slice(0, 3)
        .map((r) => `[${r.title}](${r.url}): ${r.content.slice(0, 300)}`)
        .join('\n\n');
  log('info', `Web research summary built from ${Math.min(tavilyResults.length, 3)} results`);

  let samsaragpt_response = null;
  if (process.env.SAMSARAGPT_STUB !== 'true') {
    const raw = await querySamsaraGPT(
      ctx.account_name,
      'full account profile',
      process.env.SAMSARAGPT_API_KEY!,
      process.env.SAMSARAGPT_API_URL!,
      log
    );
    const unavailable = 'samsaragpt_available' in (raw as object) &&
      (raw as { samsaragpt_available: boolean }).samsaragpt_available === false;
    samsaragpt_response = unavailable ? null : raw;
  } else {
    log('warn', 'SamsaraGPT skipped — SAMSARAGPT_STUB=true');
  }

  return { web_research_summary, samsaragpt_response };
}
```

- [ ] **Step 3: Instrument company-report.ts**

```ts
export async function runCompanyReport(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  log('info', `Synthesizing report from account plan + web research + SamsaraGPT`);
  const company_report = await synthesizeReport(
    ctx.account_plan_summary as AccountPlanSummary,
    ctx.samsaragpt_response as SamsaraGPTResponse | null,
    ctx.web_research_summary ?? '',
    ctx.samsaragpt_response !== null && ctx.samsaragpt_response !== undefined,
    log
  );
  if (!company_report.exec_sponsor?.name && !company_report.exec_sponsor) {
    company_report.exec_sponsor = { name: ctx.exec_sponsor, title: '' };
    log('warn', `exec_sponsor not resolved by SamsaraGPT — using hint: "${ctx.exec_sponsor}"`);
  }
  return { company_report };
}
```

- [ ] **Step 4: Instrument hero-image.ts**

```ts
export async function runHeroImage(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  const report = ctx.company_report as any;
  log('info', `Looking up hero image for industry: "${report.industry}", language: "${report.language ?? 'en-US'}"`);
  let hero = await getHeroImage(report.industry, report.language ?? 'en-US', log);
  if (!hero && report.language !== 'en-US') {
    log('warn', 'No hero image for locale — falling back to en-US');
    hero = await getHeroImage(report.industry, 'en-US', log);
  }
  if (!hero) throw new Error('No hero image found for industry: ' + report.industry);
  log('info', `Hero image selected — contentful id: ${hero.contentful_id}`);
  return { hero_image_contentful_id: hero.contentful_id };
}
```

- [ ] **Step 5: Instrument exec-quote.ts**

```ts
export async function runExecQuote(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  const report = ctx.company_report as any;
  const resolvedSponsorName = report.exec_sponsor?.name ?? ctx.exec_sponsor;
  log('info', 'Fetching executive quotes from Airtable');
  const quotes = await getExecutiveQuotes(log);
  if (quotes.length === 0) throw new Error('No executive quotes in Airtable');
  log('info', `${quotes.length} quotes available — selecting best match for ${report.account_name} (${report.industry}), sponsor: ${resolvedSponsorName}`);

  const anthropic = new Anthropic();
  const quotesText = quotes
    .map((q: any, i: number) => `[${i + 1}] Theme: ${q.theme}\nQuote: "${q.quote_text}"`)
    .join('\n\n');
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 16,
    messages: [{
      role: 'user',
      content: `Select the most relevant exec quote number (respond with just the number) for ${report.account_name} (${report.industry}, ${report.segment}). Exec sponsor: ${resolvedSponsorName}.\n\n${quotesText}`,
    }],
  });
  const idx = parseInt((response.content[0] as any).text.trim(), 10) - 1;
  const chosen = quotes[Math.max(0, Math.min(idx, quotes.length - 1))] as any;
  log('info', `Selected exec quote ${idx + 1}/${quotes.length}`);
  return { exec_quote: { text: chosen.quote_text, contentful_id: chosen.contentful_id ?? '' } };
}
```

- [ ] **Step 6: Instrument customer-quote.ts, case-studies.ts, cta-selection.ts**

**customer-quote.ts:**
```ts
export async function runCustomerQuote(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  const report = ctx.company_report as any;
  log('info', 'Fetching customer quotes from Airtable');
  const allQuotes = await getQuotes(log);
  let candidates = allQuotes.filter(
    (q: any) => q.industry?.toLowerCase() === report.industry?.toLowerCase() &&
                q.segment?.toLowerCase() === report.segment?.toLowerCase()
  );
  if (candidates.length === 0) candidates = allQuotes;
  if (candidates.length === 0) throw new Error('No customer quotes in Airtable');
  log('info', `${candidates.length} candidate quotes — selecting best match for ${report.account_name} (${report.industry})`);

  const anthropic = new Anthropic();
  const quotesText = candidates
    .map((q: any, i: number) => `[${i + 1}] ${q.account ?? q.company}: "${q.quote ?? q.quote_text}"`)
    .join('\n\n');
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6', max_tokens: 16,
    messages: [{ role: 'user', content: `Pick the most relevant customer quote number for ${report.account_name} (${report.industry}):\n\n${quotesText}` }],
  });
  const idx = parseInt((response.content[0] as any).text.trim(), 10) - 1;
  const chosen = candidates[Math.max(0, Math.min(idx, candidates.length - 1))] as any;
  const contentfulId = chosen.entry_id_prod ?? chosen.contentful_id ?? '';
  log('info', `Customer quote selected — contentful id: ${contentfulId}`);
  return { customer_quote_contentful_id: contentfulId };
}
```

**case-studies.ts:**
```ts
export async function runCaseStudies(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  const report = ctx.company_report as any;
  log('info', 'Fetching case studies from Airtable');
  const all = await getCaseStudies(log);
  const valid = all.filter((cs: any) => cs.contentful_id_image && cs.contentful_id_logo && cs.contentful_id_logo_hover);
  if (valid.length === 0) throw new Error('No valid case studies in Airtable');
  log('info', `${valid.length} valid case studies — selecting 3 best for ${report.account_name} (${report.industry})`);

  const anthropic = new Anthropic();
  const listText = valid.map((cs: any, i: number) => `[${i + 1}] ${cs.title ?? cs.company}: ${(cs.text ?? cs.metric_title)?.slice(0, 100)}`).join('\n');
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6', max_tokens: 32,
    messages: [{ role: 'user', content: `Pick 3 case study numbers (comma-separated) most relevant to ${report.account_name} (${report.industry}):\n\n${listText}` }],
  });
  const picks = (response.content[0] as any).text
    .split(',').map((s: string) => parseInt(s.trim(), 10) - 1)
    .filter((i: number) => i >= 0 && i < valid.length).slice(0, 3);
  if (picks.length < 3) {
    for (let i = 0; i < valid.length && picks.length < 3; i++) {
      if (!picks.includes(i)) picks.push(i);
    }
  }
  const case_studies = picks.map((i: number) => valid[i]);
  log('info', `3 case studies selected`);
  return { case_studies };
}
```

**cta-selection.ts** — `fetchCtas` is a private function in this file that calls Airtable directly; add `log?` to it:
```ts
async function fetchCtas(log?: StepLogger): Promise<CtaRecord[]> {
  log?.('info', 'Fetching CTAs from Airtable');
  const base = new Airtable({ apiKey: process.env.AIRTABLE_API_KEY }).base(process.env.AIRTABLE_BASE_ID!);
  const records = await base(CTA_TABLE_ID).select().firstPage();
  const results = records.filter(/* unchanged */).map(/* unchanged */);
  log?.('info', `${results.length} CTAs loaded`);
  return results;
}

export async function runCtaSelection(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  const ctas = await fetchCtas(log);
  if (ctas.length === 0) throw new Error('no valid CTAs found after filtering blank fields');

  const report = ctx.company_report as CompanyReport;
  log('info', `Selecting CTA for ${ctx.account_name} from ${ctas.length} options`);
  // ...rest of function unchanged...
  log('info', `CTA selected — text: "${cta_text}"`);
  return { cta_text, cta_url };
}
```

- [ ] **Step 7: Instrument logo-compositing.ts**

```ts
export async function runLogoCompositing(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  log('info', 'Reading Samsara wordmark and company logo');
  const [samsaraSvg, companyLogo] = await Promise.all([
    fs.readFile(WORDMARK_PATH),
    fs.readFile(ctx.logo_path),
  ]);
  log('info', `Company logo loaded — ${(companyLogo.length / 1024).toFixed(0)} KB`);

  const composited = await compositeLogos(samsaraSvg, companyLogo, DIMS, log);
  const fileName = `${ctx.account_name.toLowerCase().replace(/\s+/g, '-')}-logo.png`;
  log('info', `Uploading composited logo as "${fileName}"`);

  const logo_asset_id = await uploadToContentful(composited, fileName, {
    spaceId: process.env.CONTENTFUL_SPACE_ID!,
    managementToken: process.env.CONTENTFUL_MANAGEMENT_TOKEN!,
  }, log);

  return { logo_asset_id };
}
```

- [ ] **Step 8: Instrument copy-generation.ts**

```ts
export async function runCopyGeneration(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  const report = ctx.company_report as any;
  log('info', 'Loading section templates from Airtable');
  const allTemplates = await getSectionTemplates(log);
  log('info', `${SECTION_MANIFEST.length} sections to generate`);
  const generated_sections = [];

  for (const [i, entry] of SECTION_MANIFEST.entries()) {
    log('info', `Generating section: ${entry.name} (${i + 1}/${SECTION_MANIFEST.length})`);
    const template = allTemplates.find(
      (t: any) => t.section_name.toLowerCase() === entry.name.toLowerCase()
    );
    if (!template) throw new Error(`Section template not found: "${entry.name}"`);
    const generated = await generateSection({ entry, template, companyReport: report, /* ... */ });
    generated_sections.push(generated);
  }

  log('info', `All ${generated_sections.length} sections generated`);
  return { generated_sections };
}
```

- [ ] **Step 9: Instrument image-selection.ts**

```ts
export async function runImageSelection(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  const imageBank = await getImageBank(log);
  log('info', `Image bank loaded — ${imageBank.length} images available`);
  const report = ctx.company_report as Record<string, unknown>;
  // ...existing setup...
  for (const [i, slot] of SECTION_GROUPS.entries()) {
    log('info', `Selecting image for slot ${i + 1}/${SECTION_GROUPS.length} (group: ${slot.group})`);
    // ...selection logic unchanged...
    log('info', `Slot ${i + 1} — selected contentful id: ${chosen.contentful_id}`);
  }
  return { section_images };
}
```

- [ ] **Step 10: Instrument build-trigger.ts**

```ts
export async function runBuildTrigger(ctx: JobContext, log: StepLogger): Promise<Partial<JobContext>> {
  log('info', 'Assembling build payload');
  const payload = assemblePayload(sessionLike);
  log('info', `Payload assembled — ${Object.keys(payload).length} fields`);
  const token = process.env.SAMSARA_BUILD_API_TOKEN!;

  const result = await runBuildWithPolling({
    payload,
    slackUserId: ctx.job_id,
    jobId: ctx.job_id,
    token,
    updateSession: async () => {},
    existingBuildJobId: undefined,
    log,
  });

  return { staging_url: result.staging_url };
}
```

Note: update `runBuildWithPolling` opts type in `build-api-client.ts` to accept `log?: StepLogger`.

- [ ] **Step 11: Run full test suite**

```bash
cd vibes/microsite-pipeline && npx jest --no-coverage 2>&1 | tail -30
```

Expected: All tests pass.

- [ ] **Step 12: Commit**

```bash
git add vibes/microsite-pipeline/src/server/pipeline/steps/
git commit -m "feat(logs): instrument all pipeline steps with detailed log entries"
```

---

### Task 4: LogPanel component

**Files:**
- Create: `src/client/components/LogPanel.tsx`
- Create: `src/client/__tests__/LogPanel.test.tsx`

- [ ] **Step 1: Write failing tests**

Create `src/client/__tests__/LogPanel.test.tsx`:

```tsx
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import LogPanel from '../components/LogPanel';
import * as api from '../api';

jest.mock('../api', () => ({ getStatus: jest.fn(), getLogs: jest.fn() }));
const mockGetLogs = api.getLogs as jest.Mock;
const mockGetStatus = api.getStatus as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockGetStatus.mockResolvedValue({ job_id: 'j1', status: 'running', current_step: 'web_research', result_url: null, error: null });
  mockGetLogs.mockResolvedValue([]);
});
afterEach(() => jest.useRealTimers());

it('renders nothing when jobId is null', () => {
  const { container } = render(<LogPanel jobId={null} onClose={jest.fn()} />);
  expect(container.firstChild).toBeNull();
});

it('renders "Execution Log" header when jobId is set', async () => {
  render(<LogPanel jobId="j1" onClose={jest.fn()} />);
  await waitFor(() => expect(screen.getByText(/execution log/i)).toBeInTheDocument());
});

it('groups log entries by step', async () => {
  mockGetLogs.mockResolvedValue([
    { step: 'web_research', timestamp: '2026-05-11T10:00:01Z', message: 'Tavily search started', level: 'info' },
    { step: 'web_research', timestamp: '2026-05-11T10:00:03Z', message: 'Tavily returned 5 results', level: 'info' },
    { step: 'company_report', timestamp: '2026-05-11T10:00:05Z', message: 'Synthesizing report', level: 'info' },
  ]);
  render(<LogPanel jobId="j1" onClose={jest.fn()} />);
  await waitFor(() => screen.getByText('Tavily search started'));
  expect(screen.getByText('web_research')).toBeInTheDocument();
  expect(screen.getByText('company_report')).toBeInTheDocument();
  expect(screen.getByText('Tavily returned 5 results')).toBeInTheDocument();
});

it('renders download button', async () => {
  render(<LogPanel jobId="j1" onClose={jest.fn()} />);
  await waitFor(() => screen.getByText(/download/i));
  expect(screen.getByText(/download/i)).toBeInTheDocument();
});

it('calls onClose when ✕ is clicked', async () => {
  const onClose = jest.fn();
  render(<LogPanel jobId="j1" onClose={onClose} />);
  await waitFor(() => screen.getByText('✕'));
  screen.getByText('✕').click();
  expect(onClose).toHaveBeenCalled();
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
cd vibes/microsite-pipeline && npx jest LogPanel --no-coverage 2>&1 | tail -20
```

Expected: FAIL — component doesn't exist.

- [ ] **Step 3: Implement LogPanel.tsx**

Create `src/client/components/LogPanel.tsx`:

```tsx
import React, { useEffect, useRef, useState } from 'react';
import { getLogs, getStatus, LogEntry, JobStatus } from '../api';

const STEP_ORDER = [
  'account_plan_analysis', 'web_research', 'company_report',
  'hero_image', 'exec_quote', 'customer_quote', 'case_studies',
  'logo_compositing', 'cta_selection', 'copy_generation',
  'image_selection', 'build_trigger',
];

interface Props {
  jobId: string | null;
  onClose: () => void;
}

function levelColor(level: LogEntry['level']): string {
  if (level === 'success') return '#2dd4bf';
  if (level === 'error') return '#f43f5e';
  if (level === 'warn') return '#f59e0b';
  return '#8888aa';
}

function stepBorderColor(entries: LogEntry[], stepKey: string, currentStep: string | null): string {
  if (entries.some(l => l.level === 'error')) return '#f43f5e';
  if (entries.some(l => l.level === 'success')) return '#2dd4bf';
  if (currentStep === stepKey) return '#7c3aed';
  return '#2e2e52';
}

function stepHeaderColor(entries: LogEntry[], stepKey: string, currentStep: string | null): string {
  if (entries.some(l => l.level === 'error')) return '#f43f5e';
  if (entries.some(l => l.level === 'success')) return '#2dd4bf';
  if (currentStep === stepKey) return '#a78bfa';
  return '#4a4a6a';
}

function formatDownload(logs: LogEntry[]): string {
  return logs.map(l => {
    const time = new Date(l.timestamp).toLocaleTimeString();
    const lvl = l.level.toUpperCase().padEnd(7);
    return `[${time}] [${lvl}] [${l.step}] ${l.message}`;
  }).join('\n');
}

export default function LogPanel({ jobId, onClose }: Props) {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [status, setStatus] = useState<JobStatus | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const userScrolledUp = useRef(false);

  useEffect(() => {
    if (!jobId) return;
    setLogs([]); setStatus(null); userScrolledUp.current = false;

    let active = true;
    async function poll() {
      const [s, l] = await Promise.all([
        getStatus(jobId!).catch(() => null),
        getLogs(jobId!).catch(() => [] as LogEntry[]),
      ]);
      if (!active) return;
      if (s) setStatus(s);
      if (l.length) setLogs(l);
      if (s && (s.status === 'completed' || s.status === 'failed')) clearInterval(interval);
    }

    const initialTimer = setTimeout(poll, 0);
    const interval = setInterval(poll, 3000);
    return () => { active = false; clearTimeout(initialTimer); clearInterval(interval); };
  }, [jobId]);

  useEffect(() => {
    if (userScrolledUp.current) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [logs]);

  if (!jobId) return null;

  const grouped = STEP_ORDER.map(key => ({
    key,
    entries: logs.filter(l => l.step === key),
  })).filter(g => g.entries.length > 0);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    userScrolledUp.current = el.scrollTop + el.clientHeight < el.scrollHeight - 20;
  }

  function handleDownload() {
    const text = formatDownload(logs);
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${jobId}-logs.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const currentStep = status?.current_step ?? null;

  return (
    <div style={{ position: 'fixed', top: 52, right: 420, width: 380, bottom: 0, background: '#05050f', borderLeft: '1px solid #1e1e35', display: 'flex', flexDirection: 'column', zIndex: 99 }}>
      <div style={{ padding: '12px 16px', borderBottom: '1px solid #1e1e35', display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: '#a78bfa', flex: 1 }}>Execution Log</span>
        <button onClick={handleDownload} style={{ background: '#1e1e35', border: 'none', color: '#8888aa', fontSize: 11, padding: '3px 10px', borderRadius: 4, cursor: 'pointer' }}>↓ Download</button>
        <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#4a4a6a', fontSize: 18, cursor: 'pointer' }}>✕</button>
      </div>

      <div ref={scrollRef} onScroll={handleScroll} style={{ flex: 1, overflowY: 'auto', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {grouped.map(({ key, entries }) => {
          const borderColor = stepBorderColor(entries, key, currentStep);
          const headerColor = stepHeaderColor(entries, key, currentStep);
          const isRunning = currentStep === key && !entries.some(l => l.level === 'success' || l.level === 'error');
          return (
            <div key={key} style={{ borderLeft: `2px solid ${borderColor}`, paddingLeft: 10 }}>
              <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: '.06em', color: headerColor, marginBottom: 4 }}>
                {key}{isRunning ? ' ···' : ''}
              </div>
              {entries.map((l, i) => (
                <div key={i} style={{ display: 'flex', gap: 10, fontFamily: 'monospace', fontSize: 10, lineHeight: 1.7 }}>
                  <span style={{ color: '#2e2e52', flexShrink: 0 }}>{new Date(l.timestamp).toLocaleTimeString()}</span>
                  <span style={{ color: levelColor(l.level) }}>{l.message}</span>
                </div>
              ))}
            </div>
          );
        })}
        {grouped.length === 0 && (
          <div style={{ color: '#2e2e52', fontSize: 11, fontFamily: 'monospace' }}>Waiting for logs…</div>
        )}
      </div>
    </div>
  );
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
cd vibes/microsite-pipeline && npx jest LogPanel --no-coverage 2>&1 | tail -20
```

Expected: All 5 tests PASS.

- [ ] **Step 5: Commit**

```bash
git add vibes/microsite-pipeline/src/client/components/LogPanel.tsx \
        vibes/microsite-pipeline/src/client/__tests__/LogPanel.test.tsx
git commit -m "feat(logs): add LogPanel component with step-grouped log view and download"
```

---

### Task 5: Wire LogPanel into App + update JobDrawer

**Files:**
- Modify: `src/client/components/JobDrawer.tsx`
- Modify: `src/client/App.tsx`
- Modify: `src/client/__tests__/JobDrawer.test.tsx`

- [ ] **Step 1: Write a failing test for the "Logs →" button in JobDrawer**

Add to `src/client/__tests__/JobDrawer.test.tsx`:

```ts
it('calls onToggleLogs when "Logs →" button is clicked', async () => {
  const onToggleLogs = jest.fn();
  render(<JobDrawer jobId="j1" onClose={jest.fn()} onToggleLogs={onToggleLogs} logsOpen={false} />);
  await waitFor(() => screen.getByText(/logs/i));
  fireEvent.click(screen.getByText(/logs/i));
  expect(onToggleLogs).toHaveBeenCalled();
});
```

- [ ] **Step 2: Run test to verify it fails**

```bash
cd vibes/microsite-pipeline && npx jest JobDrawer --no-coverage 2>&1 | tail -20
```

Expected: FAIL — `onToggleLogs` prop doesn't exist yet.

- [ ] **Step 3: Update JobDrawer.tsx**

Add `onToggleLogs?: () => void` and `logsOpen?: boolean` to Props. Add the "Logs →" button in the header:

```tsx
interface Props {
  jobId: string | null;
  onClose: () => void;
  onToggleLogs?: () => void;
  logsOpen?: boolean;
}

// In the header div, between the job info and the ✕ button:
{onToggleLogs && (
  <button
    onClick={onToggleLogs}
    style={{
      background: logsOpen ? '#2a1a4e' : '#1a0a2e',
      border: `1px solid ${logsOpen ? '#7c3aed' : '#3a1a5e'}`,
      color: '#a78bfa',
      fontSize: 11,
      fontWeight: 600,
      padding: '3px 10px',
      borderRadius: 4,
      cursor: 'pointer',
    }}
  >
    Logs {logsOpen ? '←' : '→'}
  </button>
)}
```

- [ ] **Step 4: Update App.tsx**

```tsx
import LogPanel from './components/LogPanel';

// Add to state:
const [logPanelOpen, setLogPanelOpen] = useState(false);

// Close log panel when drawer closes:
function handleDrawerClose() {
  setSelectedJobId(null);
  setLogPanelOpen(false);
}

// Update main content margin (add logPanelOpen offset):
// marginRight: selectedJobId ? (logPanelOpen ? 800 : 420) : 0

// Pass new props to JobDrawer:
<JobDrawer
  jobId={selectedJobId}
  onClose={handleDrawerClose}
  onToggleLogs={() => setLogPanelOpen(p => !p)}
  logsOpen={logPanelOpen}
/>

// Render LogPanel when both a job is selected and logs are open:
{selectedJobId && logPanelOpen && (
  <LogPanel jobId={selectedJobId} onClose={() => setLogPanelOpen(false)} />
)}
```

- [ ] **Step 5: Run full test suite**

```bash
cd vibes/microsite-pipeline && npx jest --no-coverage 2>&1 | tail -30
```

Expected: All tests pass.

- [ ] **Step 6: Commit**

```bash
git add vibes/microsite-pipeline/src/client/components/JobDrawer.tsx \
        vibes/microsite-pipeline/src/client/App.tsx \
        vibes/microsite-pipeline/src/client/__tests__/JobDrawer.test.tsx
git commit -m "feat(logs): wire LogPanel into App, add Logs toggle button to JobDrawer"
```
