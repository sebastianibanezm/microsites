# Competitive Edge Dashboard — Design Spec

**Date:** 2026-04-17  
**Status:** Approved  
**Author:** Sebastian Ibanez

---

## 1. Overview

A local-first competitive intelligence dashboard for Samsara's Product Marketing team. It monitors competitor news daily (via Tavily + Firecrawl), detects positioning changes on competitor websites, and enables one-click AI content generation (battle cards, blog posts, email copy, social posts) from any article.

**Primary goal:** Replace manual competitor monitoring with an automated daily feed so the PM team can adjust value-based messaging in near-real time.

---

## 2. Scope

### In scope
- Next.js app (local, no auth) at `packages/apps/competitive-edge/`
- Daily news scraping via Tavily search + Firecrawl article extraction
- Weekly competitor website crawl with diff-based change detection
- Competitor CRUD (add/remove competitors)
- Article feed with cards, tags, and dates
- Article detail slide-in panel (right)
- Content generation agent panel (slides in left of article panel)
- SQLite + Prisma for all persistence
- Claude SDK streaming for content generation

### Out of scope (v1)
- Authentication
- Deployment / AWS hosting
- Weekly email to PM team (post-deploy phase)
- Screenshot capture for email reports

---

## 3. Package Structure

Add `"packages/apps/competitive-edge"` to the root `package.json` `workspaces` array so the monorepo resolves `@samsara-microsite/shared` and other internal packages correctly.

```
packages/apps/competitive-edge/
├── prisma/
│   ├── schema.prisma
│   └── seed.ts
├── src/
│   ├── app/
│   │   ├── page.tsx                  # Main dashboard
│   │   ├── layout.tsx
│   │   └── api/
│   │       ├── competitors/
│   │       │   ├── route.ts          # GET list, POST create
│   │       │   └── [id]/
│   │       │       ├── route.ts      # DELETE
│   │       │       └── articles/route.ts
│   │       ├── scrape/route.ts       # POST — trigger full scrape cycle
│   │       └── generate/route.ts    # POST — SSE stream for content gen
│   ├── components/
│   │   ├── Dashboard.tsx
│   │   ├── ActivityChart.tsx         # Lazy-loaded (no SSR) ApexCharts wrapper
│   │   ├── CompetitorFeed.tsx
│   │   ├── ArticleCard.tsx
│   │   ├── ArticlePanel.tsx          # Right slide-in panel
│   │   └── GeneratePanel.tsx         # Left-of-article slide-in panel
│   ├── lib/
│   │   ├── scraper.ts                # Orchestrates Tavily + Firecrawl
│   │   ├── site-monitor.ts           # Firecrawl crawl + diff logic
│   │   ├── content-generator.ts      # Claude SDK streaming
│   │   └── prisma.ts                 # Prisma client singleton
│   └── types.ts
├── package.json
├── next.config.ts
└── tailwind.config.ts
```

---

## 4. Data Models

```prisma
model Competitor {
  id        String   @id @default(cuid())
  name      String
  website   String   @unique   // unique constraint enables safe upsert in seed
  logoUrl   String?
  addedAt   DateTime @default(now())

  articles  Article[]
  snapshots SiteSnapshot[]
}

model Article {
  id           String     @id @default(cuid())
  competitorId String
  competitor   Competitor @relation(fields: [competitorId], references: [id], onDelete: Cascade)

  title        String
  url          String     @unique
  summary      String
  fullContent  String     // Firecrawl markdown output; no hard size cap but aim for <50KB per article
  tags         Json       // stored as JSON array in SQLite TEXT column; always parsed at API layer
  publishedAt  DateTime
  scrapedAt    DateTime   @default(now())
  source       String     // "tavily" | "firecrawl" | "site-monitor"
}

model SiteSnapshot {
  id           String     @id @default(cuid())
  competitorId String
  competitor   Competitor @relation(fields: [competitorId], references: [id], onDelete: Cascade)

  pageUrl      String
  rawContent   String     // Firecrawl markdown (normalized text, not raw HTML); typically 5–30KB per page
  diffSummary  String?    // null on first snapshot
  snapshotAt   DateTime   @default(now())
}
```

**`tags` serialization boundary:** Prisma `Json` type maps to SQLite `TEXT` with automatic JSON serialization. API routes always return `tags` as `string[]` — never raw JSON string. No manual `JSON.parse` needed in components.

**`rawContent` size note:** Firecrawl returns markdown, not raw HTML — typical pages are 5–30KB. Store up to 3 pages per competitor per snapshot. At 10 competitors × 3 pages × 30KB × 52 weeks ≈ 46MB/year, well within SQLite's practical limits.

---

## 5. Pre-loaded Competitors

Seed script at `prisma/seed.ts` uses `upsert` on `website` (unique) so re-running migrations never duplicates rows:

```ts
await prisma.competitor.upsert({
  where: { website: 'motive.com' },
  update: {},
  create: { name: 'Motive', website: 'motive.com' },
})
```

| # | Name | Website |
|---|------|---------|
| 1 | Motive | motive.com |
| 2 | Geotab | geotab.com |
| 3 | Verizon Connect | verizonconnect.com |
| 4 | Lytx | lytx.com |
| 5 | Omnitracs | omnitracs.com |
| 6 | Platform Science | platformscience.com |
| 7 | Teletrac Navman | teletracnavman.com |
| 8 | Trimble Fleet | trimble.com/fleet |
| 9 | Zonar Systems | zonarsystems.com |
| 10 | Azuga | azuga.com |

---

## 6. API Routes

### `POST /api/scrape`
Triggers a full scrape cycle for all (or a specific) competitor.

**Route config (top of file):**
```ts
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
```

**Concurrency:** Use `p-limit(3)` to cap simultaneous Firecrawl/Claude calls. Wrap all per-competitor work in `Promise.allSettled` so one failure doesn't abort the batch.

**Steps:**
1. For each competitor (concurrency ≤ 3), call Tavily search: `"${competitor.name} fleet management news"`
2. For each result URL not already in DB, call Firecrawl scrape to get full markdown content
3. Call Claude to generate a 2-sentence summary + `string[]` tags from the content
4. Save `Article` records to DB (skip on unique URL conflict)
5. Crawl competitor homepage + `/pricing` + `/product` with Firecrawl; diff markdown against last `SiteSnapshot`; if changed, save new snapshot with `diffSummary` and create a `source: "site-monitor"` Article

**Response:** `{ articlesAdded: number, changesDetected: number }`

### `GET /api/competitors`
Returns all competitors with article counts.

### `POST /api/competitors`
Body: `{ name, website }`. Creates competitor, triggers first scrape.

### `DELETE /api/competitors/[id]`
Cascades to articles and snapshots.

### `GET /api/competitors/[id]/articles`
Query params: `?limit=20&offset=0`. Returns paginated articles sorted by `publishedAt` desc.

### `POST /api/generate`

**Route config (top of file):**
```ts
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
```

**Response:** Use `new Response(new ReadableStream(...))` with `Content-Type: text/event-stream`. Do **not** use `res.write` (incompatible with App Router).

**Request body:**
```ts
{
  articleId: string
  contentType: "battle-card" | "blog-post" | "email-copy" | "social-post"
}
```

Each SSE event:
- `{ type: "log", message: string }` — agent step (skill loaded, tool called)
- `{ type: "content", delta: string }` — markdown output chunk
- `{ type: "error", message: string }` — stream closes after this
- `{ type: "done" }` — stream complete

---

## 7. Scraping Cadence (Local Dev)

In v1 (local), scraping is **always manual** — triggered by the "↻ Refresh" button or `POST /api/scrape`. There is no background scheduler.

The "daily" and "weekly" cadences described in the architecture section apply to the future deployed version (AWS EventBridge cron). The UI shows "Last refreshed: [timestamp]" from a `lastScrapedAt` value stored in a `Config` key-value table or `localStorage`.

---

## 8. UI Layout & Interaction

### States

**State 1 — Dashboard only**
- Top nav: Samsara logo (orange), "Competitive Edge" title, last-refreshed timestamp, Refresh button, Add Competitor button
- Activity chart (ApexCharts line, dark theme, `#00D4FF` primary series color) showing articles/day per competitor over 14 days
- Full-page feed: competitors stacked vertically, each with a header row (avatar, name, article count, "View all" link) and a horizontal scroll of article cards
- Site-change cards highlighted with neon border

**State 2 — Article panel open**
- Article detail panel (340px) slides in from the right
- Dashboard compresses left
- Panel contents (top to bottom):
  - Header: close button, competitor badge, source + date
  - Title (large)
  - Meta row: date, read time
  - URL (own line, below meta)
  - Tags
  - Summary (neon left-border pull quote)
  - Full article in formatted markdown
  - "✦ Generate Competitive Content" button (neon, pinned bottom)

**State 3 — Generation panel open**
- Generation panel slides in to the LEFT of the article detail panel
- Article panel stays anchored on the right
- Dashboard compresses further left
- Generation panel contents (top to bottom):
  - Header: title ("✦ Generating [Content Type]"), article context subtitle, close button
  - Content type selector tabs: Battle Card / Blog Post / Email Copy / Social Post
  - Agent log (scrollable): pulsing green dot, completed ✓ and active ⟳ steps showing skill names and MCP tool calls
  - Output: formatted markdown (tables, blockquotes, headings, lists)
  - "⬇ Download as Markdown" button (neon ghost, pinned bottom)

### Panel order (left → right)
```
[Dashboard feed] → [Generation panel] → [Article detail panel]
```

### ApexCharts — SSR note
`ActivityChart.tsx` must be loaded client-side only:
```ts
const ActivityChart = dynamic(() => import('./ActivityChart'), { ssr: false })
```
This prevents `window is not defined` crashes during Next.js server rendering.

---

## 9. Scraping Architecture

### News scraping (on-demand / future: daily)
1. **Tavily** — search `"${name} news"` to get recent article URLs + snippets
2. **Firecrawl** — extract full markdown content from each URL
3. **Claude** (`claude-sonnet-4-6`) — generate 2-sentence summary + `string[]` tags
4. Dedup by URL (`@unique` on `Article.url`) — Prisma upsert skips duplicates

### Site change detection (on-demand / future: weekly)
1. **Firecrawl** — scrape homepage + `/pricing` + `/product` as markdown
2. Diff markdown against last `SiteSnapshot` (simple string diff; flag if edit distance > 5%)
3. If changed, call Claude to summarize what changed (e.g. "Hero changed from X to Y")
4. Save new snapshot + create `source: "site-monitor"` Article card

---

## 10. Content Generation Agent

Uses `claude-sonnet-4-6` via the Anthropic SDK with streaming enabled.

**System prompt context includes:**
- Article full content
- Competitor name
- Content type requested
- Samsara product positioning (from `samsara-sales-intel` + `samsara-value-selling` skill context baked into system prompt)
- SamsaraGPT query for relevant differentiators (called before stream starts; result injected into prompt)

**Log events emitted (SSE):**
```
✓ samsara-sales-intel — loaded competitive positioning for {competitor}
✓ samsara-value-selling — retrieved CVF goals and outcome metrics
✓ SamsaraGPT — queried product differentiators vs {competitor}
✓ Tavily — fetched recent customer reviews
⟳ Drafting {contentType}…
```

**Output formats by content type:**

| Type | Structure |
|------|-----------|
| Battle Card | Competitor narrative, head-to-head table, objection handlers, proof points |
| Blog Post | 600-word thought leadership piece countering competitor positioning |
| Email Copy | Subject line + 3-paragraph outreach email for AEs |
| Social Post | LinkedIn post (200 words) + Twitter/X thread (5 tweets) |

---

## 11. Styling

- **Framework:** Tailwind CSS
- **Dark theme:** `#0D1117` background, `#1A2332` nav/panel surfaces
- **Brand accent:** `#FF6600` Samsara logo only
- **Primary highlight:** `#00D4FF` neon light blue — buttons, borders, tags, hover states, agent indicators
- **Charts:** ApexCharts (client-side only), dark mode, smooth line chart
- **Font:** System font stack (`-apple-system, BlinkMacSystemFont, 'Segoe UI'`)

---

## 12. Error Handling

- Scrape failures per-competitor are logged and skipped; `Promise.allSettled` ensures other competitors continue
- Failed Firecrawl article fetches fall back to Tavily snippet as `fullContent`
- SSE generation errors emit `{ type: "error", message: string }` and close the stream
- All DB operations use Prisma's built-in error types; API routes return appropriate HTTP status codes

---

## 13. Local Development

```bash
# Add to root package.json workspaces array first:
# "packages/apps/competitive-edge"

cd packages/apps/competitive-edge
npm install
npx prisma migrate dev --name init   # creates SQLite DB + runs seed (upsert-safe)
npm run dev                           # http://localhost:3000
```

Required environment variables (`.env.local`):
```
ANTHROPIC_API_KEY=
TAVILY_API_KEY=
FIRECRAWL_API_KEY=
```
