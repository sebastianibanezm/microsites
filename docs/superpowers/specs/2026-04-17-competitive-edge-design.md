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

```
packages/apps/competitive-edge/
├── prisma/
│   └── schema.prisma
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
│   │   ├── ActivityChart.tsx         # ApexCharts line chart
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
  website   String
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
  fullContent  String
  tags         String     // JSON array stored as string
  publishedAt  DateTime
  scrapedAt    DateTime   @default(now())
  source       String     // "tavily" | "firecrawl" | "site-monitor"
}

model SiteSnapshot {
  id           String     @id @default(cuid())
  competitorId String
  competitor   Competitor @relation(fields: [competitorId], references: [id], onDelete: Cascade)

  pageUrl      String
  rawContent   String
  diffSummary  String?    // null on first snapshot
  snapshotAt   DateTime   @default(now())
}
```

---

## 5. Pre-loaded Competitors

The database is seeded with Samsara's top 10 competitors on first run:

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

**Steps:**
1. For each competitor, call Tavily search: `"${competitor.name} fleet management news"`
2. For each result URL not already in DB, call Firecrawl scrape to get full content
3. Generate a summary + tags using Claude
4. Save `Article` records to DB
5. Crawl competitor homepage with Firecrawl; diff against last `SiteSnapshot`; if changed, save new snapshot with a `diffSummary` and create a `site-monitor` Article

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
**Request body:**
```ts
{
  articleId: string
  contentType: "battle-card" | "blog-post" | "email-copy" | "social-post"
}
```
**Response:** SSE stream. Each event is either:
- `{ type: "log", message: string }` — agent step (skill loaded, tool called)
- `{ type: "content", delta: string }` — markdown output chunk
- `{ type: "done" }` — stream complete

---

## 7. UI Layout & Interaction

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
  - Agent log (scrollable): pulsing green dot, list of completed ✓ and active ⟳ steps showing skill names and MCP tool calls
  - Output: beautifully formatted markdown (tables, blockquotes, headings, lists)
  - "⬇ Download as Markdown" button (neon ghost, pinned bottom)

### Panel order (left → right)
```
[Dashboard feed] → [Generation panel] → [Article detail panel]
```

---

## 8. Scraping Architecture

### News scraping (daily / on-demand)
1. **Tavily** (`mcp__tavily__tavily_search`) — search `"${name} news"` to get recent article URLs + snippets
2. **Firecrawl** (`mcp__firecrawl__firecrawl_scrape`) — extract full content from each URL
3. **Claude** (`claude-sonnet-4-6`) — generate 2-sentence summary + tags array from full content
4. Dedup by URL before inserting

### Site change detection (weekly / on-demand)
1. **Firecrawl** (`mcp__firecrawl__firecrawl_scrape`) — crawl competitor homepage + `/pricing` + `/product`
2. Diff raw text against last `SiteSnapshot`
3. If diff > threshold, call Claude to summarize what changed (e.g. "Hero changed from X to Y")
4. Save new snapshot + create a `source: "site-monitor"` Article card

---

## 9. Content Generation Agent

Uses `claude-sonnet-4-6` via the Anthropic SDK with streaming enabled.

**System prompt context includes:**
- Article full content
- Competitor name
- Content type requested
- Samsara product positioning (from `samsara-sales-intel` + `samsara-value-selling` skill context)
- SamsaraGPT query for relevant differentiators

**Log events emitted (SSE):**
```
✓ samsara-sales-intel — loaded competitive positioning for {competitor}
✓ samsara-value-selling — retrieved CVF goals and outcome metrics
✓ mcp__SamsaraGPT__ask_samsaragpt — queried product differentiators
✓ mcp__tavily__tavily_search — fetched recent customer reviews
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

## 10. Styling

- **Framework:** Tailwind CSS
- **Dark theme:** `#0D1117` background, `#1A2332` nav/panel surfaces
- **Brand accent:** `#FF6600` Samsara logo only
- **Primary highlight:** `#00D4FF` neon light blue — buttons, borders, tags, hover states, agent indicators
- **Charts:** ApexCharts, dark mode, smooth line chart
- **Font:** System font stack (`-apple-system, BlinkMacSystemFont, 'Segoe UI'`)

---

## 11. Error Handling

- Scrape failures per-competitor are logged and skipped; other competitors continue
- Failed Firecrawl article fetches fall back to Tavily snippet as `fullContent`
- SSE generation errors emit `{ type: "error", message: string }` and close the stream
- All DB operations use Prisma's built-in error types; API routes return appropriate HTTP status codes

---

## 12. Local Development

```bash
cd packages/apps/competitive-edge
npm install
npx prisma migrate dev --name init   # creates SQLite DB + runs seed
npm run dev                           # http://localhost:3000
```

Seed script (`prisma/seed.ts`) inserts the 10 pre-loaded competitors on first run.

Required environment variables (`.env.local`):
```
ANTHROPIC_API_KEY=
TAVILY_API_KEY=
FIRECRAWL_API_KEY=
```
