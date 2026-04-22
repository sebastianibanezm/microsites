# Pipeline Dashboard — Design Spec

**Date:** 2026-04-22
**Author:** Sebastian Ibanez
**Status:** Approved

---

## Problem

The microsite pipeline currently has no UI. Triggering a job requires a raw `curl` command, and there is no way to observe what step is running or inspect logs without tailing the server process. This creates friction for non-technical users and makes debugging slow.

---

## Solution

A single-page React dashboard served by the existing Express server. It has two sections: a **New Request** form and a **Jobs** list. Clicking a job opens a **right-side drawer** showing each pipeline step and an expandable execution log per step.

---

## Architecture

The existing Express server in `vibes/microsite-pipeline/src/server/index.ts` gains a static file handler that serves the compiled React app from `dist/`. Vite handles the client build. The API routes (`/api/run`, `/api/status/:jobId`) are unchanged.

```
vibes/microsite-pipeline/
├── vite.config.ts               — new, run from this directory
├── dist/                        — Vite build output (served by Express)
└── src/
    ├── client/
    │   ├── index.html
    │   ├── main.tsx
    │   ├── App.tsx
    │   ├── api.ts               — typed fetch wrappers
    │   └── components/
    │       ├── NewRequestForm.tsx
    │       ├── JobsList.tsx
    │       └── JobDrawer.tsx
    └── server/
        └── index.ts             — gains: /api/logs route + static file serving
```

---

## Visual Design

**Palette:** Deep navy base (`#0d0d1f`) with two accent colours:
- **Violet** (`#7c3aed`) — primary actions only: button, input focus ring
- **Teal** (`#2dd4bf`) — live status: running dot glow, active job border, step ✓ marks
- **All text is white** (`#ffffff`) for primary labels, `#4a4a6a` for timestamps/meta only
- Borders: `#1e1e35` · Inputs/step backgrounds: `#08081a`

---

## Components

### NewRequestForm

Fields:
- `account_name` — text input (required)
- `exec_sponsor` — text input (required)
- `pdf_base64` — file upload zone, accepts PDF, max 20 MB, converted to base64 on select
- `logo_base64` — file upload zone, accepts PNG/SVG, max 5 MB, converted to base64 on select

On submit:
1. Validates all four fields are present and within size limits — shows inline error if not
2. `POST /api/run` with `X-Api-Key: <VITE_API_KEY>` header
3. On 202: clears the form, prepends the new job_id to the jobs list
4. On error: shows server error message below the button

### JobsList

- Renders a row for each job ID stored in state
- Job IDs are persisted to `localStorage` under the key `"msp_job_ids"` as a JSON array of strings, newest first. Loaded on mount. Capped at 50 entries — oldest are dropped when the cap is exceeded.
- Polls `GET /api/status/:jobId` every 3 seconds for jobs with `status: 'running' | 'pending'`. Completed/failed jobs are not polled again.
- On network failure: silently skip that cycle and retry on the next tick. Never remove a job due to network errors alone.
- On 404: increment a per-job miss counter. Remove from list after 3 consecutive 404 responses.
- Each row shows: status dot (animated teal pulse if running), account name, exec sponsor + job_id, current step badge, relative timestamp, chevron
- Clicking a row opens the drawer and highlights the row with a teal border
- Rows are sorted newest first

### JobDrawer

- Slides in from the right (fixed panel, 420 px wide); main content shifts left via `margin-right`
- Header: account name, job_id, exec sponsor, elapsed time since job start
- Body: pipeline steps rendered in hardcoded display order, grouped by step number and parallel label

**Step display order:**

| Group | Step key | Display name |
|---|---|---|
| Step 1 — Parallel | `account_plan_analysis` | Account Plan Analysis |
| Step 1 — Parallel | `web_research` | Web Research |
| Step 2 | `company_report` | Company Report |
| Step 3 — Parallel | `hero_image` | Hero Image |
| Step 3 — Parallel | `exec_quote` | Exec Quote |
| Step 3 — Parallel | `customer_quote` | Customer Quote |
| Step 3 — Parallel | `case_studies` | Case Studies |
| Step 3 — Parallel | `logo_compositing` | Logo Compositing |
| Step 3 — Parallel | `cta_selection` | CTA Selection |
| Step 4 | `copy_generation` | Copy Generation |
| Step 5 | `image_selection` | Image Selection |
| Step 6 | `build_trigger` | Build Trigger |

A step is considered **done** if any log entry exists with `level: 'success'` for that step key. It is **running** if `current_step === stepKey` and not yet done. It is **failed** if any log entry exists with `level: 'error'` for that step key. Otherwise it is **pending**.

Each step row shows:
- Icon: teal ✓ (done) · white `…` on violet ring (running) · numbered grey circle (pending) · red `✕` (failed)
- Step name in white
- Duration in seconds (shown when done) or "running" / "pending" label in muted grey
- Caret `›` (rotates 90° when expanded) — only shown on steps that have log entries

Clicking a step header toggles an **execution log** below it — a fixed-height 150 px monospace scroll area. Log lines are coloured by `level`:
- `success` → teal (`#2dd4bf`)
- `info` → muted white (`#8888aa`)
- `warn` → amber (`#f59e0b`)
- `error` → red (`#f43f5e`)
- Timestamps → `#2e2e52`

**Log polling:** The drawer polls `GET /api/logs/:jobId` every 3 seconds, same cadence as status. Both intervals are started together when a job is opened. Both intervals are cleared immediately when the job status becomes non-running and non-pending (i.e. `completed` or `failed`) — even if the drawer remains open. They are also cleared when the drawer closes. Status is the source of truth for step state; logs are additive display data. Stale log data from a previous poll is never cleared — new entries are appended.

**Completed job with result URL:** When `status === 'completed'` and `result_url` is present, the drawer footer shows a "View Microsite →" link.

---

## Server Changes

### Static file serving (`index.ts`)

The compiled client is output to `vibes/microsite-pipeline/dist/`. At runtime the compiled server is at `vibes/microsite-pipeline/dist-server/server/index.js` (TypeScript compiles to `dist-server/`). The path from the compiled server file to the client dist is therefore `../` (one level up, sibling directory).

However, since the project uses `ts-node` directly (not a separate compile step), `__dirname` resolves to `vibes/microsite-pipeline/src/server/`. The client dist is at `vibes/microsite-pipeline/dist/`, so the relative path from source is `../../dist`.

Add after all `/api` routes:
```ts
app.use(express.static(path.join(__dirname, '../../dist')));
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, '../../dist/index.html'));
});
```

The Dockerfile copies the built `dist/` folder into the image alongside the server source, so this path is valid in both dev (`ts-node`) and production (Docker).

### New endpoint: `GET /api/logs/:jobId`

Response shape:
```ts
type LogEntry = {
  step: string;       // matches step keys in the display table above
  timestamp: string;  // ISO 8601
  message: string;
  level: 'info' | 'success' | 'warn' | 'error';
};
// Response: LogEntry[]  (empty array if job unknown)
```

Requires `X-Api-Key` header (same middleware as all other `/api/*` routes).

In-memory store: `Map<string, LogEntry[]>` in `src/server/pipeline/log-store.ts`.

Exported functions:
- `appendLog(jobId: string, entry: LogEntry): void` — push to the job's array; cap per-job at 500 entries (drop oldest)
- `getLogs(jobId: string): LogEntry[]` — return the array or `[]` if unknown

The runner calls `appendLog` at step start (`level: 'info'`), step completion (`level: 'success'`), and step failure (`level: 'error'`). No log eviction by job age — entries live until the server process restarts.

---

## Build & Dev Setup

All commands run from `vibes/microsite-pipeline/`.

**New packages:**
- `react`, `react-dom`, `@vitejs/plugin-react`, `vite` — client build
- `@types/react`, `@types/react-dom` — TypeScript types

**`vite.config.ts`** (at `vibes/microsite-pipeline/vite.config.ts`):
```ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  root: 'src/client',                          // relative to vibes/microsite-pipeline/
  build: { outDir: '../../dist', emptyOutDir: true },  // outputs to vibes/microsite-pipeline/dist/
  server: { proxy: { '/api': 'http://localhost:3000' } },
});
```

**New scripts in `package.json`:**
```json
"build:client": "vite build",
"dev:client": "vite",
"dev:server": "ts-node-dev -r tsconfig-paths/register --respawn src/server/index.ts"
```

**`VITE_API_KEY`** — added to `.env.example`. Read in client via `import.meta.env.VITE_API_KEY`.

**Dockerfile update:** Add `RUN npm run build:client` after `npm ci` in the build stage, before starting the server stage. The `dist/` folder is copied into the final image.

---

## Error Handling

| Scenario | Behaviour |
|---|---|
| Required field missing on submit | Inline validation message below the field, no network call |
| File exceeds size limit | Inline error shown on file select, before encode |
| `/api/run` returns non-202 | Show server error message below submit button |
| `/api/status` network failure | Skip cycle, retry on next tick |
| `/api/status` returns 404 three times | Remove job from list |
| `/api/logs` network failure | Show "logs unavailable" in log area, retry next tick |
| localStorage corrupted / quota exceeded | Catch error, reset to empty array, continue |

---

## Testing

- `log-store.ts` (unit): `appendLog` stores entries; `getLogs` returns in order; unknown jobId returns `[]`; entries beyond 500 are dropped from the front
- `GET /api/logs/:jobId` (integration): returns entries written by `appendLog`; returns `[]` for unknown job; requires `X-Api-Key`
- `NewRequestForm`: renders all four fields; submit with missing field shows error; valid submit calls `POST /api/run`; file > size limit shows error without submitting
- `JobsList`: renders job rows from state; polls only running/pending jobs; stops polling on terminal status; 3× 404 removes row; new job from submit appears in list
- `JobDrawer`: renders steps in correct group order; step state derived from log levels; clicking step toggles log; completed job shows result link

---

## Files Changed

| File | Change |
|---|---|
| `src/client/index.html` | New — Vite entry point |
| `src/client/main.tsx` | New — React root |
| `src/client/App.tsx` | New — layout shell |
| `src/client/api.ts` | New — typed fetch wrappers |
| `src/client/components/NewRequestForm.tsx` | New |
| `src/client/components/JobsList.tsx` | New |
| `src/client/components/JobDrawer.tsx` | New |
| `src/server/pipeline/log-store.ts` | New — in-memory log store |
| `src/server/pipeline/runner.ts` | Add `appendLog` calls at step start/end |
| `src/server/index.ts` | Add `GET /api/logs/:jobId` + static file serving |
| `vite.config.ts` | New |
| `package.json` | Add React/Vite deps and scripts |
| `.env.example` | Add `VITE_API_KEY` |
| `Dockerfile` | Add `npm run build:client` in build stage |

---

## Out of Scope

- Authentication on the dashboard (static files are public within the vibe's oauth2-proxy boundary)
- Persistent log storage (ephemeral — in-memory only, lost on server restart)
- Retry / re-run failed jobs from the UI
- Pagination of the jobs list
