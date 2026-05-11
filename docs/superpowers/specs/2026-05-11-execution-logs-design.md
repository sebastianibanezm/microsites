# Execution Logs — Design Spec
_2026-05-11_

## Overview

Add a detailed execution log panel to the microsite pipeline dashboard. Users can open a second panel alongside the existing step drawer to see every log entry emitted during a run, grouped by step, with a download option.

## Goals

- Surface granular per-step log detail in the UI — no truncation, no summarizing
- Instrument all step functions and library clients to emit detailed entries
- Keep the implementation in-memory (no persistence required)
- Provide a download button to export the full log as a plain-text file

## Architecture

### Data flow

```
Step function / library client
    → ctx.log(level, message)
    → appendLog(jobId, { step, timestamp, message, level })
    → in-memory Map (log-store)
    → GET /api/logs/:jobId  (polled every 3s)
    → LogPanel component
```

### Backend changes

#### 1. `JobContext` — add `log` function

Add a `log: (level: LogLevel, message: string) => void` field to `JobContext`. The runner binds this when entering each step, capturing the step name in a closure:

```ts
ctx.log = (level, message) =>
  appendLog(ctx.job_id, { step: currentStep, timestamp: new Date().toISOString(), message, level });
```

Since parallel steps run concurrently, each step's log calls are tagged with the step name captured at the time `step()` is invoked — interleaving is correct by design.

#### 2. `log-store` — bump `MAX_ENTRIES`

Increase from 500 → 2000 to accommodate the increased log volume from detailed instrumentation.

#### 3. Step function instrumentation

Each step function receives `ctx` (with `ctx.log`) and emits entries for:
- Key inputs used (PDF size, account name, template count, etc.)
- Sub-operations (e.g. "Generating section: Hero (1/8)")
- Completion with result summary (e.g. "8 sections generated")

Steps to instrument: `account-plan-analysis`, `web-research`, `company-report`, `hero-image`, `exec-quote`, `customer-quote`, `case-studies`, `logo-compositing`, `cta-selection`, `copy-generation`, `image-selection`, `build-trigger`.

#### 4. Library client instrumentation

Each shared client accepts an optional `log` parameter (same signature as `ctx.log`) and emits entries around API calls:

| Client | Logged events |
|---|---|
| `samsaragpt-client` | Request start (model, token estimate), response time, errors |
| `tavily-client` | Search query, result count, retry attempts |
| `airtable-client` | Operation type, record counts, errors |
| `slack-client` | Message destination, send result |
| `contentful-uploader` | Asset name, upload result, Contentful ID |

Clients that don't receive a `log` param are silent (no change to existing behavior).

### Frontend changes

#### 1. `LogPanel` component (new)

A fixed right-side panel positioned to the right of `JobDrawer`:

- **Header**: "Execution Log" label + "↓ Download" button + close (✕)
- **Body**: scrollable, monospace, logs grouped by step in pipeline order
- **Step group**: colored left border (teal = done, purple = running, red = failed, dim = pending/no logs yet), step name as header, log lines below with timestamp + colored message
- **Running step**: shows "···" suffix on the step name header
- **Auto-scroll**: follows new entries while job is running; stops if user scrolls up
- **Polling**: same 3s interval as `JobDrawer`, stops when job reaches terminal state

#### 2. Download

Button in the panel header triggers a client-side download of `<jobId>-logs.txt`. Format:

```
[10:01:03] [INFO]    [account_plan_analysis] Starting step
[10:01:03] [INFO]    [account_plan_analysis] Reading PDF (2.1MB)
[10:01:04] [INFO]    [account_plan_analysis] Calling SamsaraGPT (~4200 tokens)
[10:01:06] [INFO]    [account_plan_analysis] SamsaraGPT responded in 2.1s
[10:01:06] [SUCCESS] [account_plan_analysis] Completed step
```

#### 3. `App.tsx` — log panel state

Add `logPanelOpen: boolean` state. The "Logs →" button in `JobDrawer`'s header toggles it. When open, the main content area shrinks by an additional ~360px (same transition as the drawer). The log panel closes automatically when the drawer closes.

#### 4. `JobDrawer` — "Logs →" button

Add a small "Logs →" button in the drawer header (right of the job title, left of ✕). Purple tint to distinguish from the teal step status colors. Emits an `onToggleLogs` callback to `App`.

## Component structure

```
App
├── NewRequestForm
├── JobsList
├── JobDrawer          ← adds onToggleLogs prop, "Logs →" button in header
└── LogPanel (new)     ← receives jobId, onClose; manages its own poll loop
```

## Out of scope

- Log persistence (DynamoDB or otherwise) — in-memory only
- Log search / text filtering — grouped-by-step view is sufficient
- SSE / WebSocket streaming — polling every 3s is sufficient
- Exposing raw structured JSON data — plain-text download only

## Success criteria

- Every step emits at least 3 meaningful log entries beyond start/complete
- Every external API call (SamsaraGPT, Tavily, Airtable, Slack, Contentful) is logged with request intent and response outcome
- Log panel renders all entries without truncation
- Download produces a complete, readable plain-text file
- No regressions to existing step drawer or job list behavior
