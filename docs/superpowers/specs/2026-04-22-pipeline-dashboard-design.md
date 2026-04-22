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
src/
├── client/
│   ├── index.html
│   ├── main.tsx
│   ├── App.tsx
│   ├── components/
│   │   ├── NewRequestForm.tsx   — form section
│   │   ├── JobsList.tsx         — polling jobs list
│   │   └── JobDrawer.tsx        — right-side step/log drawer
│   └── api.ts                   — typed fetch wrappers for /api/run and /api/status
└── server/
    └── index.ts                 — gains: serve dist/, fallback to index.html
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
2. `POST /api/run` with `X-Api-Key` header (value from `VITE_API_KEY` env var)
3. On 202: clears the form, scrolls the Jobs section into view
4. On error: shows error message below the button

### JobsList

- Fetches all jobs by polling `GET /api/status/:jobId` for each known job ID
- Job IDs are accumulated in component state: seeded from `localStorage` on mount, updated on each successful submit
- Polls every 3 seconds for any job with `status: 'running' | 'pending'`; stops polling a job when it reaches `completed` or `failed`
- Each row shows: status dot (animated teal pulse if running), account name, exec sponsor + job_id, current step badge, relative timestamp, chevron
- Clicking a row opens the drawer and highlights the row with a teal border
- Rows are sorted newest first

### JobDrawer

- Slides in from the right (fixed panel, 420 px wide); main content shifts left
- Header: account name, job_id, exec sponsor, elapsed time since job start
- Body: pipeline steps rendered in order, grouped by step number and parallel label

**Step list (hardcoded display order, matches pipeline execution):**

| Group | Steps |
|---|---|
| Step 1 — Parallel | Account Plan Analysis, Web Research |
| Step 2 | Company Report |
| Step 3 — Parallel | Hero Image, Exec Quote, Customer Quote, Case Studies, Logo Compositing, CTA Selection |
| Step 4 | Copy Generation |
| Step 5 | Image Selection |
| Step 6 | Build Trigger |

Each step row shows:
- Icon: teal ✓ (done) · white `…` on violet ring (running) · numbered grey circle (pending) · red `✕` (failed)
- Step name (white)
- Duration (seconds elapsed, shown when done) or "running" / "pending" label
- Caret `›` (rotates when expanded) — only shown if step has a log

Clicking a step header toggles an **execution log** below it — a fixed-height (150 px) monospace scroll area showing timestamped lines. Log lines are coloured:
- Teal — success/completion lines
- White — active/in-progress lines
- `#8888aa` — neutral info lines
- `#2e2e52` — timestamps

**Log data source:** The current `GET /api/status/:jobId` response only returns `current_step`. To show per-step logs, the server needs a new endpoint:

`GET /api/logs/:jobId` — returns an array of log entries:
```ts
{ step: string; timestamp: string; message: string; level: 'info' | 'ok' | 'warn' | 'error' }[]
```

Logs are written in-memory by the runner via a lightweight `appendLog(jobId, entry)` helper. They are not persisted to Airtable (ephemeral — only available while the server is running). The drawer fetches this endpoint every 3 seconds for running jobs, same cadence as status polling.

**Completed job with result URL:** When `status === 'completed'` and `result_url` is present, the drawer footer shows a "View Microsite →" link.

---

## Server Changes

### Static file serving (`index.ts`)

After all API routes, add:
```ts
import path from 'path';
app.use(express.static(path.join(__dirname, '../../dist')));
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, '../../dist/index.html')));
```

### New endpoint: `GET /api/logs/:jobId`

In-memory log store: `Map<string, LogEntry[]>` in a new file `src/server/pipeline/log-store.ts`. Exported functions: `appendLog(jobId, entry)` and `getLogs(jobId)`.

The runner calls `appendLog` at key points in each step (start, success, error). The endpoint returns `getLogs(jobId)` as JSON.

---

## Build & Dev Setup

**New packages:**
- `react`, `react-dom`, `@vitejs/plugin-react` — React + Vite
- `vite` — build tool
- `@types/react`, `@types/react-dom` — TypeScript types

**New scripts in `package.json`:**
```json
"build:client": "vite build",
"dev:client": "vite",
"dev:server": "ts-node-dev -r tsconfig-paths/register --respawn src/server/index.ts"
```

**`vite.config.ts`** (new file):
```ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  root: 'src/client',
  build: { outDir: '../../dist', emptyOutDir: true },
  server: { proxy: { '/api': 'http://localhost:3000' } },
});
```

**`src/client/index.html`** — Vite entry point, loads `main.tsx`.

**`VITE_API_KEY`** — added to `.env.example`. The client reads it via `import.meta.env.VITE_API_KEY`.

**Dockerfile update:** Add a Vite build step before the server stage:
```dockerfile
RUN npm run build:client
```

---

## Error Handling

| Scenario | Behaviour |
|---|---|
| Required field missing on submit | Inline validation message, no network call |
| File too large | Inline error before encode |
| `/api/run` returns non-202 | Show server error message below button |
| `/api/status` fetch fails | Silently retry next poll cycle |
| `/api/logs` fetch fails | Show "logs unavailable" in log area |
| Job not found in poll | Remove from list after 3 consecutive 404s |

---

## Testing

- `NewRequestForm`: renders all fields; submit with missing field shows error; valid submit calls `POST /api/run`; file > size limit shows error without submitting
- `JobsList`: renders job rows; polls status; stops polling completed jobs; new job from submit appears in list
- `JobDrawer`: renders steps in correct group order; clicking step toggles log; completed job shows result link
- `log-store.ts` (unit): `appendLog` stores entries; `getLogs` returns in order; unknown jobId returns `[]`
- `GET /api/logs/:jobId` (integration): returns entries written by `appendLog`; returns `[]` for unknown job

---

## Files Changed

| File | Change |
|---|---|
| `src/client/index.html` | New — Vite entry |
| `src/client/main.tsx` | New — React root |
| `src/client/App.tsx` | New — layout (topbar + NewRequestForm + JobsList + JobDrawer) |
| `src/client/api.ts` | New — typed fetch wrappers |
| `src/client/components/NewRequestForm.tsx` | New |
| `src/client/components/JobsList.tsx` | New |
| `src/client/components/JobDrawer.tsx` | New |
| `src/server/pipeline/log-store.ts` | New — in-memory log store |
| `src/server/pipeline/runner.ts` | Add `appendLog` calls at step start/end |
| `src/server/index.ts` | Add `/api/logs/:jobId` route + static file serving |
| `vite.config.ts` | New |
| `package.json` | Add React/Vite deps and scripts |
| `.env.example` | Add `VITE_API_KEY` |
| `Dockerfile` | Add `npm run build:client` step |

---

## Out of Scope

- Authentication on the dashboard (protected by `X-Api-Key` on all `/api/*` routes; static files are public within the vibe's oauth2-proxy boundary)
- Persistent log storage (logs are ephemeral, in-memory only)
- Retry / re-run failed jobs from the UI
- Pagination of the jobs list
