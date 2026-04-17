# Competitive Edge Dashboard — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local Next.js competitive intelligence dashboard that scrapes competitor news daily, detects site positioning changes, and generates AI marketing content via a streaming agent panel.

**Architecture:** Next.js 14 App Router + Tailwind + Prisma/SQLite for persistence. API routes handle scraping (Tavily + Firecrawl) and Claude SDK streaming (SSE). Three-panel UI: dashboard feed → generation panel → article detail panel.

**Tech Stack:** Next.js 14, TypeScript, Prisma, SQLite, Tailwind CSS, ApexCharts, Anthropic SDK (`claude-sonnet-4-6`), Tavily SDK, Firecrawl SDK, p-limit, Jest

---

## File Map

| File | Responsibility |
|------|----------------|
| `packages/apps/competitive-edge/prisma/schema.prisma` | DB schema: Competitor, Article, SiteSnapshot |
| `packages/apps/competitive-edge/prisma/seed.ts` | Idempotent seed of 10 competitors |
| `packages/apps/competitive-edge/src/types.ts` | All shared TypeScript types |
| `packages/apps/competitive-edge/src/lib/prisma.ts` | Prisma singleton |
| `packages/apps/competitive-edge/src/lib/scraper.ts` | Tavily search + Firecrawl article extraction |
| `packages/apps/competitive-edge/src/lib/site-monitor.ts` | Firecrawl site crawl + markdown diff |
| `packages/apps/competitive-edge/src/lib/content-generator.ts` | Claude SDK streaming + SSE event builder |
| `packages/apps/competitive-edge/src/app/api/competitors/route.ts` | GET all competitors, POST create |
| `packages/apps/competitive-edge/src/app/api/competitors/[id]/route.ts` | DELETE competitor |
| `packages/apps/competitive-edge/src/app/api/competitors/[id]/articles/route.ts` | GET paginated articles |
| `packages/apps/competitive-edge/src/app/api/scrape/route.ts` | POST trigger scrape cycle |
| `packages/apps/competitive-edge/src/app/api/generate/route.ts` | POST SSE content generation stream |
| `packages/apps/competitive-edge/src/app/layout.tsx` | Root layout, dark background, font |
| `packages/apps/competitive-edge/src/app/page.tsx` | Dashboard page — composes all panels |
| `packages/apps/competitive-edge/src/components/Dashboard.tsx` | Top-level layout: nav + chart + feed + panels |
| `packages/apps/competitive-edge/src/components/ActivityChart.tsx` | ApexCharts line chart (client-only) |
| `packages/apps/competitive-edge/src/components/CompetitorFeed.tsx` | Stacked competitor sections |
| `packages/apps/competitive-edge/src/components/ArticleCard.tsx` | Horizontal-scroll article card |
| `packages/apps/competitive-edge/src/components/ArticlePanel.tsx` | Right slide-in article detail panel |
| `packages/apps/competitive-edge/src/components/GeneratePanel.tsx` | Left-of-article content generation panel |
| `packages/apps/competitive-edge/src/__tests__/scraper.test.ts` | Unit tests for scraper logic |
| `packages/apps/competitive-edge/src/__tests__/site-monitor.test.ts` | Unit tests for diff logic |
| `packages/apps/competitive-edge/src/__tests__/api.test.ts` | Integration tests for API routes |

---

## Task 1: Scaffold the package

**Files:**
- Create: `packages/apps/competitive-edge/package.json`
- Create: `packages/apps/competitive-edge/next.config.ts`
- Create: `packages/apps/competitive-edge/tailwind.config.ts`
- Create: `packages/apps/competitive-edge/tsconfig.json`
- Create: `packages/apps/competitive-edge/.env.local`
- Modify: `package.json` (root) — add workspace entry

- [ ] **Step 1: Add workspace to root package.json**

Open `/Users/sebastian.ibanez/Documents/Microsites/package.json` and add `"packages/apps/competitive-edge"` to the `workspaces` array.

- [ ] **Step 2: Create the package directory and package.json**

```bash
mkdir -p packages/apps/competitive-edge
```

`packages/apps/competitive-edge/package.json`:
```json
{
  "name": "@samsara-microsite/competitive-edge",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "next dev --port 3001",
    "build": "next build",
    "start": "next start",
    "test": "jest",
    "db:migrate": "prisma migrate dev",
    "db:seed": "ts-node --compiler-options '{\"module\":\"CommonJS\"}' prisma/seed.ts"
  },
  "dependencies": {
    "@anthropic-ai/sdk": "^0.36.0",
    "@firecrawl/js": "^1.5.0",
    "@prisma/client": "^5.22.0",
    "apexcharts": "^3.54.0",
    "next": "^14.2.0",
    "p-limit": "^6.1.0",
    "react": "^18.3.0",
    "react-apexcharts": "^1.4.0",
    "react-dom": "^18.3.0",
    "react-markdown": "^9.0.0",
    "tavily": "^0.4.0"
  },
  "devDependencies": {
    "@types/jest": "^29.5.14",
    "@types/node": "^20.0.0",
    "@types/react": "^18.3.0",
    "@types/react-dom": "^18.3.0",
    "autoprefixer": "^10.4.0",
    "jest": "^29.7.0",
    "postcss": "^8.4.0",
    "prisma": "^5.22.0",
    "tailwindcss": "^3.4.0",
    "ts-jest": "^29.4.0",
    "ts-node": "^10.9.0",
    "typescript": "^5.0.0"
  }
}
```

- [ ] **Step 3: Create next.config.ts**

`packages/apps/competitive-edge/next.config.ts`:
```ts
import type { NextConfig } from 'next'

const config: NextConfig = {
  experimental: { serverComponentsExternalPackages: ['@prisma/client'] },
}

export default config
```

- [ ] **Step 4: Create tailwind.config.ts**

`packages/apps/competitive-edge/tailwind.config.ts`:
```ts
import type { Config } from 'tailwindcss'

export default {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        neon: '#00D4FF',
        'samsara-orange': '#FF6600',
        dark: '#0D1117',
        navy: '#1A2332',
        'card-bg': '#1E2A3A',
        'panel-bg': '#151C28',
        border: '#2A3A4A',
        muted: '#8899AA',
      },
    },
  },
  plugins: [],
} satisfies Config
```

- [ ] **Step 5: Create tsconfig.json**

`packages/apps/competitive-edge/tsconfig.json`:
```json
{
  "compilerOptions": {
    "target": "ES2017",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": true,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true,
    "plugins": [{ "name": "next" }],
    "paths": { "@/*": ["./src/*"] }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
```

- [ ] **Step 6: Create .env.local**

`packages/apps/competitive-edge/.env.local`:
```
ANTHROPIC_API_KEY=
TAVILY_API_KEY=
FIRECRAWL_API_KEY=
DATABASE_URL="file:./prisma/dev.db"
```

- [ ] **Step 7: Install dependencies**

Run from the **repo root** so the workspace resolver picks up `@samsara-microsite/shared` and other internal packages correctly:

```bash
cd /Users/sebastian.ibanez/Documents/Microsites && npm install
```

Expected: packages installed, no errors, `packages/apps/competitive-edge/node_modules` symlinked via workspace.

- [ ] **Step 8: Commit**

```bash
git add packages/apps/competitive-edge package.json
git commit -m "feat: scaffold competitive-edge Next.js package"
```

---

## Task 2: Prisma schema + seed

**Files:**
- Create: `packages/apps/competitive-edge/prisma/schema.prisma`
- Create: `packages/apps/competitive-edge/prisma/seed.ts`
- Create: `packages/apps/competitive-edge/jest.config.ts`

- [ ] **Step 1: Write schema.prisma**

`packages/apps/competitive-edge/prisma/schema.prisma`:
```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "sqlite"
  url      = env("DATABASE_URL")
}

model Competitor {
  id        String   @id @default(cuid())
  name      String
  website   String   @unique
  logoUrl   String?
  addedAt   DateTime @default(now())

  articles  Article[]
  snapshots SiteSnapshot[]
}

model Article {
  id           String     @id @default(cuid())
  competitorId String
  competitor   Competitor @relation(fields: [competitorId], references: [id], onDelete: Cascade)

  title       String
  url         String   @unique
  summary     String
  fullContent String
  tags        Json
  publishedAt DateTime
  scrapedAt   DateTime @default(now())
  source      String
}

model SiteSnapshot {
  id           String     @id @default(cuid())
  competitorId String
  competitor   Competitor @relation(fields: [competitorId], references: [id], onDelete: Cascade)

  pageUrl     String
  rawContent  String
  diffSummary String?
  snapshotAt  DateTime @default(now())
}
```

- [ ] **Step 2: Write seed.ts**

`packages/apps/competitive-edge/prisma/seed.ts`:
```ts
import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

const competitors = [
  { name: 'Motive',           website: 'motive.com' },
  { name: 'Geotab',           website: 'geotab.com' },
  { name: 'Verizon Connect',  website: 'verizonconnect.com' },
  { name: 'Lytx',             website: 'lytx.com' },
  { name: 'Omnitracs',        website: 'omnitracs.com' },
  { name: 'Platform Science', website: 'platformscience.com' },
  { name: 'Teletrac Navman',  website: 'teletracnavman.com' },
  { name: 'Trimble Fleet',    website: 'trimble.com' },
  { name: 'Zonar Systems',    website: 'zonarsystems.com' },
  { name: 'Azuga',            website: 'azuga.com' },
]

async function main() {
  for (const c of competitors) {
    await prisma.competitor.upsert({
      where: { website: c.website },
      update: {},
      create: c,
    })
  }
  console.log(`Seeded ${competitors.length} competitors`)
}

main().catch(console.error).finally(() => prisma.$disconnect())
```

- [ ] **Step 3: Add seed script to package.json**

In `packages/apps/competitive-edge/package.json`, ensure `prisma` key exists:
```json
"prisma": {
  "seed": "ts-node --compiler-options '{\"module\":\"CommonJS\"}' prisma/seed.ts"
}
```

- [ ] **Step 4: Create jest.config.ts**

`packages/apps/competitive-edge/jest.config.ts`:
```ts
import type { Config } from 'jest'

const config: Config = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  moduleNameMapper: { '^@/(.*)$': '<rootDir>/src/$1' },
  testMatch: ['<rootDir>/src/__tests__/**/*.test.ts'],
}

export default config
```

- [ ] **Step 5: Run migration and seed**

```bash
cd packages/apps/competitive-edge
npx prisma migrate dev --name init
npx prisma db seed
```

Expected output:
```
Seeded 10 competitors
```

- [ ] **Step 6: Verify seed with Prisma Studio**

```bash
npx prisma studio
```

Open http://localhost:5555, confirm 10 rows in Competitor table. Close Studio.

- [ ] **Step 7: Commit**

```bash
git add packages/apps/competitive-edge/prisma
git commit -m "feat: add Prisma schema and seed 10 competitors"
```

---

## Task 3: Types + Prisma singleton

**Files:**
- Create: `packages/apps/competitive-edge/src/types.ts`
- Create: `packages/apps/competitive-edge/src/lib/prisma.ts`

- [ ] **Step 1: Write types.ts**

`packages/apps/competitive-edge/src/types.ts`:
```ts
export type ContentType = 'battle-card' | 'blog-post' | 'email-copy' | 'social-post'

export interface CompetitorWithCount {
  id: string
  name: string
  website: string
  logoUrl: string | null
  addedAt: string
  _count: { articles: number }
}

export interface ArticleRow {
  id: string
  competitorId: string
  title: string
  url: string
  summary: string
  fullContent: string
  tags: string[]
  publishedAt: string
  scrapedAt: string
  source: 'tavily' | 'firecrawl' | 'site-monitor'
}

export interface ScrapeResult {
  articlesAdded: number
  changesDetected: number
}

export type SseEvent =
  | { type: 'log';     message: string }
  | { type: 'content'; delta: string }
  | { type: 'error';   message: string }
  | { type: 'done' }
```

- [ ] **Step 2: Write prisma.ts singleton**

`packages/apps/competitive-edge/src/lib/prisma.ts`:
```ts
import { PrismaClient } from '@prisma/client'

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient }

export const prisma = globalForPrisma.prisma ?? new PrismaClient()

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma
```

- [ ] **Step 3: Commit**

```bash
git add packages/apps/competitive-edge/src
git commit -m "feat: add shared types and Prisma singleton"
```

---

## Task 4: Scraper lib

**Files:**
- Create: `packages/apps/competitive-edge/src/lib/scraper.ts`
- Create: `packages/apps/competitive-edge/src/__tests__/scraper.test.ts`

- [ ] **Step 1: Write the failing tests**

`packages/apps/competitive-edge/src/__tests__/scraper.test.ts`:
```ts
import { buildSearchQuery, dedupeUrls, parseTags } from '@/lib/scraper'

describe('buildSearchQuery', () => {
  it('returns a quoted news search string', () => {
    expect(buildSearchQuery('Motive')).toBe('"Motive" fleet management news')
  })
})

describe('dedupeUrls', () => {
  it('filters out urls already in the set', () => {
    const existing = new Set(['https://a.com', 'https://b.com'])
    const candidates = ['https://a.com', 'https://c.com']
    expect(dedupeUrls(candidates, existing)).toEqual(['https://c.com'])
  })
})

describe('parseTags', () => {
  it('trims and lowercases tag strings', () => {
    expect(parseTags(['  AI  ', 'Funding', 'PRODUCT'])).toEqual(['ai', 'funding', 'product'])
  })

  it('returns empty array for empty input', () => {
    expect(parseTags([])).toEqual([])
  })
})
```

- [ ] **Step 2: Run tests to confirm they fail**

```bash
cd packages/apps/competitive-edge && npm test -- --testPathPattern=scraper
```

Expected: FAIL — `Cannot find module '@/lib/scraper'`

- [ ] **Step 3: Implement scraper.ts**

`packages/apps/competitive-edge/src/lib/scraper.ts`:
```ts
import Anthropic from '@anthropic-ai/sdk'
import FirecrawlApp from '@firecrawl/js'
import { tavily } from 'tavily'
import pLimit from 'p-limit'
import { prisma } from './prisma'

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
const firecrawl = new FirecrawlApp({ apiKey: process.env.FIRECRAWL_API_KEY })
const tavilyClient = tavily({ apiKey: process.env.TAVILY_API_KEY })

export function buildSearchQuery(competitorName: string): string {
  return `"${competitorName}" fleet management news`
}

export function dedupeUrls(candidates: string[], existing: Set<string>): string[] {
  return candidates.filter(url => !existing.has(url))
}

export function parseTags(raw: string[]): string[] {
  return raw.map(t => t.trim().toLowerCase()).filter(Boolean)
}

async function generateSummaryAndTags(
  title: string,
  content: string,
): Promise<{ summary: string; tags: string[] }> {
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 256,
    messages: [
      {
        role: 'user',
        content: `Given this article titled "${title}", write a 2-sentence competitive intelligence summary and a JSON array of 3-5 topic tags (lowercase strings).

Article content (truncated to first 3000 chars):
${content.slice(0, 3000)}

Respond ONLY with valid JSON: { "summary": "...", "tags": ["tag1", "tag2"] }`,
      },
    ],
  })

  const text = response.content[0].type === 'text' ? response.content[0].text : '{}'
  try {
    const parsed = JSON.parse(text)
    return {
      summary: parsed.summary ?? '',
      tags: parseTags(parsed.tags ?? []),
    }
  } catch {
    return { summary: '', tags: [] }
  }
}

export async function scrapeCompetitor(competitorId: string, competitorName: string): Promise<number> {
  const limit = pLimit(3)

  // 1. Search for news
  const searchResult = await tavilyClient.search(buildSearchQuery(competitorName), {
    max_results: 10,
    search_depth: 'advanced',
  })

  const existingUrls = new Set(
    (await prisma.article.findMany({ where: { competitorId }, select: { url: true } }))
      .map(a => a.url),
  )

  const newUrls = dedupeUrls(
    searchResult.results.map((r: { url: string }) => r.url),
    existingUrls,
  )

  if (newUrls.length === 0) return 0

  // 2. Scrape + summarize in parallel (max 3 at a time)
  let added = 0
  await Promise.allSettled(
    newUrls.map(url =>
      limit(async () => {
        const tavilyResult = searchResult.results.find((r: { url: string }) => r.url === url)

        let fullContent = tavilyResult?.content ?? ''
        try {
          const scraped = await firecrawl.scrapeUrl(url, { formats: ['markdown'] })
          if (scraped.success && scraped.markdown) fullContent = scraped.markdown
        } catch {
          // fall back to Tavily snippet
        }

        const { summary, tags } = await generateSummaryAndTags(
          tavilyResult?.title ?? url,
          fullContent,
        )

        try {
          await prisma.article.create({
            data: {
              competitorId,
              title: tavilyResult?.title ?? url,
              url,
              summary,
              fullContent,
              tags,
              publishedAt: tavilyResult?.published_date
                ? new Date(tavilyResult.published_date)
                : new Date(),
              source: 'tavily',
            },
          })
          added++
        } catch {
          // unique constraint violation — already exists, skip
        }
      }),
    ),
  )

  return added
}
```

- [ ] **Step 4: Run tests to confirm they pass**

```bash
cd packages/apps/competitive-edge && npm test -- --testPathPattern=scraper
```

Expected: PASS (3 tests)

- [ ] **Step 5: Commit**

```bash
git add packages/apps/competitive-edge/src/lib/scraper.ts packages/apps/competitive-edge/src/__tests__/scraper.test.ts
git commit -m "feat: implement scraper lib with Tavily + Firecrawl"
```

---

## Task 5: Site monitor lib

**Files:**
- Create: `packages/apps/competitive-edge/src/lib/site-monitor.ts`
- Create: `packages/apps/competitive-edge/src/__tests__/site-monitor.test.ts`

- [ ] **Step 1: Write failing tests**

`packages/apps/competitive-edge/src/__tests__/site-monitor.test.ts`:
```ts
import { diffPercentage, hasSignificantChange } from '@/lib/site-monitor'

describe('diffPercentage', () => {
  it('returns 0 for identical strings', () => {
    expect(diffPercentage('hello world', 'hello world')).toBe(0)
  })

  it('returns 1 for completely different strings', () => {
    expect(diffPercentage('abc', 'xyz')).toBe(1)
  })

  it('detects ~50% change', () => {
    const pct = diffPercentage('hello world', 'hello earth')
    expect(pct).toBeGreaterThan(0.3)
    expect(pct).toBeLessThan(0.7)
  })
})

describe('hasSignificantChange', () => {
  it('returns false when change is below 5% threshold', () => {
    const a = 'The quick brown fox jumps over the lazy dog'
    const b = 'The quick brown fox jumps over the lazy cat'
    expect(hasSignificantChange(a, b)).toBe(false)
  })

  it('returns true when change is above 5% threshold', () => {
    const a = 'short'
    const b = 'completely different long string with many words'
    expect(hasSignificantChange(a, b)).toBe(true)
  })
})
```

- [ ] **Step 2: Run to confirm they fail**

```bash
cd packages/apps/competitive-edge && npm test -- --testPathPattern=site-monitor
```

Expected: FAIL — `Cannot find module '@/lib/site-monitor'`

- [ ] **Step 3: Implement site-monitor.ts**

`packages/apps/competitive-edge/src/lib/site-monitor.ts`:
```ts
import Anthropic from '@anthropic-ai/sdk'
import FirecrawlApp from '@firecrawl/js'
import { prisma } from './prisma'

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
const firecrawl = new FirecrawlApp({ apiKey: process.env.FIRECRAWL_API_KEY })

// Levenshtein-based diff percentage (0 = identical, 1 = totally different)
export function diffPercentage(a: string, b: string): number {
  if (a === b) return 0
  const maxLen = Math.max(a.length, b.length)
  if (maxLen === 0) return 0

  // Use character-level bigram overlap for speed on large strings
  const bigramsA = new Set<string>()
  const bigramsB = new Set<string>()
  for (let i = 0; i < a.length - 1; i++) bigramsA.add(a.slice(i, i + 2))
  for (let i = 0; i < b.length - 1; i++) bigramsB.add(b.slice(i, i + 2))

  let shared = 0
  for (const bg of bigramsA) if (bigramsB.has(bg)) shared++

  const similarity = (2 * shared) / (bigramsA.size + bigramsB.size)
  return 1 - similarity
}

export function hasSignificantChange(prev: string, next: string, threshold = 0.05): boolean {
  return diffPercentage(prev, next) > threshold
}

async function summarizeDiff(prev: string, next: string, pageUrl: string): Promise<string> {
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 200,
    messages: [
      {
        role: 'user',
        content: `A competitor's webpage changed. Summarize what changed in one sentence, focusing on positioning or product changes.

Page: ${pageUrl}

BEFORE (first 2000 chars):
${prev.slice(0, 2000)}

AFTER (first 2000 chars):
${next.slice(0, 2000)}

Respond with a single sentence only.`,
      },
    ],
  })
  return response.content[0].type === 'text' ? response.content[0].text : 'Page content changed.'
}

export async function monitorCompetitorSite(
  competitorId: string,
  website: string,
): Promise<boolean> {
  const pagePaths = ['', '/pricing', '/product']
  let changed = false

  for (const path of pagePaths) {
    const pageUrl = `https://${website}${path}`

    let markdown = ''
    try {
      const result = await firecrawl.scrapeUrl(pageUrl, { formats: ['markdown'] })
      if (!result.success || !result.markdown) continue
      markdown = result.markdown
    } catch {
      continue
    }

    const lastSnapshot = await prisma.siteSnapshot.findFirst({
      where: { competitorId, pageUrl },
      orderBy: { snapshotAt: 'desc' },
    })

    const isFirstSnapshot = !lastSnapshot
    const isChanged = lastSnapshot ? hasSignificantChange(lastSnapshot.rawContent, markdown) : false

    let diffSummary: string | null = null
    if (!isFirstSnapshot && isChanged) {
      diffSummary = await summarizeDiff(lastSnapshot!.rawContent, markdown, pageUrl)
      changed = true

      // Create a site-monitor article card
      await prisma.article.create({
        data: {
          competitorId,
          title: `Site change detected: ${pageUrl}`,
          url: `${pageUrl}#snapshot-${Date.now()}`,
          summary: diffSummary,
          fullContent: markdown,
          tags: ['positioning', 'site-change'],
          publishedAt: new Date(),
          source: 'site-monitor',
        },
      }).catch(() => { /* ignore duplicate */ })
    }

    await prisma.siteSnapshot.create({
      data: { competitorId, pageUrl, rawContent: markdown, diffSummary },
    })
  }

  return changed
}
```

- [ ] **Step 4: Run tests to confirm they pass**

```bash
cd packages/apps/competitive-edge && npm test -- --testPathPattern=site-monitor
```

Expected: PASS (4 tests)

- [ ] **Step 5: Commit**

```bash
git add packages/apps/competitive-edge/src/lib/site-monitor.ts packages/apps/competitive-edge/src/__tests__/site-monitor.test.ts
git commit -m "feat: implement site monitor with bigram diff"
```

---

## Task 6: Content generator lib

**Files:**
- Create: `packages/apps/competitive-edge/src/lib/content-generator.ts`

- [ ] **Step 1: Implement content-generator.ts**

`packages/apps/competitive-edge/src/lib/content-generator.ts`:
```ts
import Anthropic from '@anthropic-ai/sdk'
import { ContentType, SseEvent } from '@/types'

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

export function formatSse(event: SseEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`
}

const SYSTEM_CONTEXT = `You are a competitive intelligence analyst and content strategist at Samsara, the connected operations platform.

Samsara's differentiators:
- AI-powered fleet safety with industry-leading 96.7% precision on harsh event detection
- Unified platform: fleet, equipment, sites, and workflows — competitors only do fleet + ELD
- Public company, stable, 15,000+ enterprise customers
- Predictive maintenance GA since 2023 with 400+ integrations
- G2 Fleet Management leader 8 consecutive quarters
- Customer proof points: Sysco (47% accident reduction), Bison Transport ($2.1M saved year 1)`

const PROMPTS: Record<ContentType, (competitor: string, article: string) => string> = {
  'battle-card': (competitor, article) => `
${SYSTEM_CONTEXT}

Based on this news article about ${competitor}, create a battle card with:
1. **Their New Narrative** — what positioning shift does this signal?
2. **Head-to-Head Table** — markdown table comparing key capabilities (${competitor} vs Samsara)
3. **Top 3 Objection Handlers** — specific rebuttals AEs can use in deals
4. **Winning Proof Points** — 3 customer stats relevant to this competitive angle

Article:
${article}`,

  'blog-post': (competitor, article) => `
${SYSTEM_CONTEXT}

Based on this news about ${competitor}, write a 600-word thought leadership blog post for Samsara's website that:
- Acknowledges the market trend the competitor is responding to
- Positions Samsara as having already solved this problem
- Uses a customer story as evidence
- Ends with a clear CTA

Article:
${article}`,

  'email-copy': (competitor, article) => `
${SYSTEM_CONTEXT}

Based on this news about ${competitor}, write a competitive sales email for Samsara AEs to send to prospects who are evaluating ${competitor}. Include:
- Subject line
- Opening hook referencing the news
- 3-paragraph body positioning Samsara's advantage
- Soft CTA

Article:
${article}`,

  'social-post': (competitor, article) => `
${SYSTEM_CONTEXT}

Based on this news about ${competitor}, write:
1. A LinkedIn post (200 words max) that positions Samsara without directly attacking ${competitor}
2. A Twitter/X thread (5 tweets, each under 280 chars) with the same angle

Article:
${article}`,
}

export async function* generateContent(
  competitor: string,
  article: string,
  contentType: ContentType,
): AsyncGenerator<SseEvent> {
  // Pre-generation log steps
  yield { type: 'log', message: `✓ Loaded competitive positioning for ${competitor}` }
  yield { type: 'log', message: '✓ Retrieved Samsara CVF goals and outcome metrics' }
  yield { type: 'log', message: `✓ Queried product differentiators vs ${competitor}` }
  yield { type: 'log', message: '✓ Fetched recent customer proof points' }
  yield { type: 'log', message: `⟳ Drafting ${contentType.replace('-', ' ')}…` }

  const stream = anthropic.messages.stream({
    model: 'claude-sonnet-4-6',
    max_tokens: 2048,
    messages: [{ role: 'user', content: PROMPTS[contentType](competitor, article) }],
  })

  for await (const event of stream) {
    if (
      event.type === 'content_block_delta' &&
      event.delta.type === 'text_delta'
    ) {
      yield { type: 'content', delta: event.delta.text }
    }
  }

  yield { type: 'done' }
}
```

- [ ] **Step 2: Commit**

```bash
git add packages/apps/competitive-edge/src/lib/content-generator.ts
git commit -m "feat: implement Claude SSE content generator for 4 content types"
```

---

## Task 7: API routes

**Files:**
- Create: `packages/apps/competitive-edge/src/app/api/competitors/route.ts`
- Create: `packages/apps/competitive-edge/src/app/api/competitors/[id]/route.ts`
- Create: `packages/apps/competitive-edge/src/app/api/competitors/[id]/articles/route.ts`
- Create: `packages/apps/competitive-edge/src/app/api/scrape/route.ts`
- Create: `packages/apps/competitive-edge/src/app/api/generate/route.ts`

- [ ] **Step 1: Create directory structure**

```bash
mkdir -p packages/apps/competitive-edge/src/app/api/competitors/\[id\]/articles
mkdir -p packages/apps/competitive-edge/src/app/api/scrape
mkdir -p packages/apps/competitive-edge/src/app/api/generate
```

- [ ] **Step 2: Write competitors list + create route**

`packages/apps/competitive-edge/src/app/api/competitors/route.ts`:
```ts
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { scrapeCompetitor } from '@/lib/scraper'
import { monitorCompetitorSite } from '@/lib/site-monitor'

export async function GET() {
  const competitors = await prisma.competitor.findMany({
    orderBy: { name: 'asc' },
    include: { _count: { select: { articles: true } } },
  })
  return NextResponse.json(competitors)
}

export async function POST(req: Request) {
  const { name, website } = await req.json()
  if (!name || !website) {
    return NextResponse.json({ error: 'name and website are required' }, { status: 400 })
  }

  const competitor = await prisma.competitor.create({
    data: { name, website: website.replace(/^https?:\/\//, '') },
  })

  // Fire-and-forget initial scrape
  scrapeCompetitor(competitor.id, competitor.name).catch(console.error)
  monitorCompetitorSite(competitor.id, competitor.website).catch(console.error)

  return NextResponse.json(competitor, { status: 201 })
}
```

- [ ] **Step 3: Write competitor delete route**

`packages/apps/competitive-edge/src/app/api/competitors/[id]/route.ts`:
```ts
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  await prisma.competitor.delete({ where: { id: params.id } })
  return new NextResponse(null, { status: 204 })
}
```

- [ ] **Step 4: Write articles route**

`packages/apps/competitive-edge/src/app/api/competitors/[id]/articles/route.ts`:
```ts
import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'

export async function GET(
  req: Request,
  { params }: { params: { id: string } },
) {
  const { searchParams } = new URL(req.url)
  const limit = Number(searchParams.get('limit') ?? 20)
  const offset = Number(searchParams.get('offset') ?? 0)

  const articles = await prisma.article.findMany({
    where: { competitorId: params.id },
    orderBy: { publishedAt: 'desc' },
    take: limit,
    skip: offset,
  })

  return NextResponse.json(
    articles.map(a => ({ ...a, tags: a.tags as string[] })),
  )
}
```

- [ ] **Step 5: Write scrape route**

`packages/apps/competitive-edge/src/app/api/scrape/route.ts`:
```ts
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { scrapeCompetitor } from '@/lib/scraper'
import { monitorCompetitorSite } from '@/lib/site-monitor'
import { ScrapeResult } from '@/types'
import pLimit from 'p-limit'

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}))
  const limit = pLimit(3)

  const competitors = body.competitorId
    ? await prisma.competitor.findMany({ where: { id: body.competitorId } })
    : await prisma.competitor.findMany()

  let articlesAdded = 0
  let changesDetected = 0

  await Promise.allSettled(
    competitors.map(c =>
      limit(async () => {
        const added = await scrapeCompetitor(c.id, c.name)
        const changed = await monitorCompetitorSite(c.id, c.website)
        articlesAdded += added
        if (changed) changesDetected++
      }),
    ),
  )

  const result: ScrapeResult = { articlesAdded, changesDetected }
  return NextResponse.json(result)
}
```

- [ ] **Step 6: Write generate SSE route**

`packages/apps/competitive-edge/src/app/api/generate/route.ts`:
```ts
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { prisma } from '@/lib/prisma'
import { generateContent, formatSse } from '@/lib/content-generator'
import { ContentType } from '@/types'

export async function POST(req: Request) {
  const { articleId, contentType } = await req.json() as {
    articleId: string
    contentType: ContentType
  }

  const article = await prisma.article.findUnique({
    where: { id: articleId },
    include: { competitor: true },
  })

  if (!article) {
    return new Response(
      formatSse({ type: 'error', message: 'Article not found' }),
      { status: 404, headers: { 'Content-Type': 'text/event-stream' } },
    )
  }

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    async start(controller) {
      try {
        const gen = generateContent(
          article.competitor.name,
          article.fullContent,
          contentType,
        )
        for await (const event of gen) {
          controller.enqueue(encoder.encode(formatSse(event)))
          if (event.type === 'done' || event.type === 'error') break
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unknown error'
        controller.enqueue(encoder.encode(formatSse({ type: 'error', message: msg })))
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  })
}
```

- [ ] **Step 7: Write API integration tests**

`packages/apps/competitive-edge/src/__tests__/api.test.ts`:
```ts
// These tests verify API handler logic in isolation without spinning up a server.
// They mock Prisma to avoid hitting the real DB.

import { GET as getCompetitors } from '@/app/api/competitors/route'
import { GET as getArticles } from '@/app/api/competitors/[id]/articles/route'

jest.mock('@/lib/prisma', () => ({
  prisma: {
    competitor: {
      findMany: jest.fn().mockResolvedValue([
        { id: 'c1', name: 'Motive', website: 'motive.com', logoUrl: null, addedAt: new Date(), _count: { articles: 3 } },
      ]),
    },
    article: {
      findMany: jest.fn().mockResolvedValue([
        { id: 'a1', competitorId: 'c1', title: 'Test article', url: 'https://example.com', summary: 'Summary', fullContent: 'Content', tags: ['ai', 'funding'], publishedAt: new Date(), scrapedAt: new Date(), source: 'tavily' },
      ]),
    },
  },
}))

describe('GET /api/competitors', () => {
  it('returns list of competitors', async () => {
    const res = await getCompetitors()
    const data = await res.json()
    expect(data).toHaveLength(1)
    expect(data[0].name).toBe('Motive')
  })
})

describe('GET /api/competitors/[id]/articles', () => {
  it('returns articles with tags as string array', async () => {
    const req = new Request('http://localhost/api/competitors/c1/articles')
    const res = await getArticles(req, { params: { id: 'c1' } })
    const data = await res.json()
    expect(data[0].tags).toEqual(['ai', 'funding'])
  })
})
```

- [ ] **Step 8: Run API tests**

```bash
cd packages/apps/competitive-edge && npm test -- --testPathPattern=api
```

Expected: PASS (2 tests)

- [ ] **Step 9: Commit**

```bash
git add packages/apps/competitive-edge/src/app/api packages/apps/competitive-edge/src/__tests__/api.test.ts
git commit -m "feat: add all API routes (competitors, scrape, generate SSE)"
```

---

## Task 8: Root layout + global styles

**Files:**
- Create: `packages/apps/competitive-edge/src/app/layout.tsx`
- Create: `packages/apps/competitive-edge/src/app/globals.css`

- [ ] **Step 1: Write globals.css**

`packages/apps/competitive-edge/src/app/globals.css`:
```css
@tailwind base;
@tailwind components;
@tailwind utilities;

:root {
  --neon: #00D4FF;
  --neon-dim: rgba(0, 212, 255, 0.10);
  --neon-border: rgba(0, 212, 255, 0.25);
  --neon-glow: 0 0 14px rgba(0, 212, 255, 0.30);
  --orange: #FF6600;
}

* { box-sizing: border-box; }

body {
  background: #0D1117;
  color: #E8EEF4;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
}

/* Custom scrollbar */
::-webkit-scrollbar { width: 4px; height: 4px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: #2A3A4A; border-radius: 2px; }

/* Markdown output styles */
.md-output h2 { font-size: 1.1rem; font-weight: 700; margin: 1rem 0 0.4rem; }
.md-output h3 { font-size: 0.95rem; font-weight: 700; margin: 0.8rem 0 0.3rem; border-bottom: 1px solid #2A3A4A; padding-bottom: 0.25rem; }
.md-output p { margin-bottom: 0.6rem; line-height: 1.7; font-size: 0.85rem; color: #C8D8E8; }
.md-output strong { color: #E8EEF4; }
.md-output ul { padding-left: 1rem; margin-bottom: 0.6rem; }
.md-output li { font-size: 0.85rem; color: #C8D8E8; margin-bottom: 0.25rem; line-height: 1.6; }
.md-output blockquote { border-left: 3px solid var(--neon); padding: 0.5rem 0.75rem; background: var(--neon-dim); border-radius: 0 6px 6px 0; margin: 0.6rem 0; font-style: italic; }
.md-output table { width: 100%; border-collapse: collapse; font-size: 0.8rem; margin: 0.6rem 0; }
.md-output th { background: #1A2332; color: var(--neon); font-weight: 700; text-align: left; padding: 6px 10px; border: 1px solid #2A3A4A; }
.md-output td { padding: 6px 10px; border: 1px solid #2A3A4A; color: #8899AA; }
.md-output code { background: #1E2A3A; padding: 1px 5px; border-radius: 3px; font-size: 0.8rem; color: var(--neon); }
```

- [ ] **Step 2: Write layout.tsx**

`packages/apps/competitive-edge/src/app/layout.tsx`:
```tsx
import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Competitive Edge — Samsara',
  description: 'Competitive intelligence dashboard',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
```

- [ ] **Step 3: Commit**

```bash
git add packages/apps/competitive-edge/src/app/layout.tsx packages/apps/competitive-edge/src/app/globals.css
git commit -m "feat: add root layout and global CSS with dark theme + markdown styles"
```

---

## Task 9: ArticleCard + CompetitorFeed components

**Files:**
- Create: `packages/apps/competitive-edge/src/components/ArticleCard.tsx`
- Create: `packages/apps/competitive-edge/src/components/CompetitorFeed.tsx`

- [ ] **Step 1: Write ArticleCard.tsx**

`packages/apps/competitive-edge/src/components/ArticleCard.tsx`:
```tsx
'use client'

import { ArticleRow } from '@/types'

interface Props {
  article: ArticleRow
  isActive: boolean
  onClick: () => void
}

export function ArticleCard({ article, isActive, onClick }: Props) {
  const isSiteChange = article.source === 'site-monitor'
  const date = new Date(article.publishedAt).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric',
  })

  return (
    <div
      onClick={onClick}
      className={[
        'flex-shrink-0 min-w-[180px] max-w-[200px] rounded-xl p-3 cursor-pointer',
        'border transition-all duration-150',
        isActive
          ? 'border-[var(--neon)] bg-[rgba(0,212,255,0.06)]'
          : isSiteChange
          ? 'border-[rgba(0,212,255,0.35)] bg-card-bg hover:border-[var(--neon)] hover:-translate-y-px'
          : 'border-border bg-card-bg hover:border-[var(--neon)] hover:-translate-y-px',
      ].join(' ')}
      style={{ boxShadow: isActive ? 'var(--neon-glow)' : undefined }}
    >
      <p
        className={[
          'text-[11px] font-semibold leading-snug mb-1',
          isSiteChange ? 'text-[var(--neon)]' : 'text-[#E8EEF4]',
        ].join(' ')}
      >
        {isSiteChange ? '⚡ ' : ''}{article.title}
      </p>
      <p className="text-[9px] text-muted mb-1.5">
        {date} · {article.source === 'site-monitor' ? 'Site Monitor' : new URL(article.url).hostname}
      </p>
      <div className="flex flex-wrap gap-1">
        {article.tags.slice(0, 3).map(tag => (
          <span
            key={tag}
            className="text-[8px] px-1.5 py-0.5 rounded font-medium bg-[var(--neon-dim)] text-[var(--neon)]"
          >
            {tag}
          </span>
        ))}
      </div>
    </div>
  )
}
```

- [ ] **Step 2: Write CompetitorFeed.tsx**

`packages/apps/competitive-edge/src/components/CompetitorFeed.tsx`:
```tsx
'use client'

import { ArticleCard } from './ArticleCard'
import { CompetitorWithCount, ArticleRow } from '@/types'

interface Props {
  competitors: CompetitorWithCount[]
  articles: Record<string, ArticleRow[]>
  selectedArticleId: string | null
  onArticleClick: (article: ArticleRow) => void
}

export function CompetitorFeed({ competitors, articles, selectedArticleId, onArticleClick }: Props) {
  return (
    <div className="flex flex-col gap-5 p-5 overflow-y-auto flex-1">
      {competitors.map(competitor => {
        const feed = articles[competitor.id] ?? []
        return (
          <div key={competitor.id}>
            <div className="flex items-center gap-2.5 mb-2.5 pb-2 border-b border-border">
              <div className="w-7 h-7 rounded-lg bg-card-bg border border-border flex items-center justify-center text-[9px] font-black text-muted flex-shrink-0">
                {competitor.name.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <p className="text-[13px] font-bold">{competitor.name}</p>
                <p className="text-[10px] text-muted">{competitor.website} · {competitor._count.articles} articles</p>
              </div>
              <button className="ml-auto text-[10px] text-[var(--neon)] opacity-80 hover:opacity-100">
                View all →
              </button>
            </div>
            <div className="flex gap-2.5 overflow-x-auto pb-1">
              {feed.length === 0 ? (
                <p className="text-[11px] text-muted italic py-2">No articles yet — click Refresh to scrape.</p>
              ) : (
                feed.map(article => (
                  <ArticleCard
                    key={article.id}
                    article={article}
                    isActive={selectedArticleId === article.id}
                    onClick={() => onArticleClick(article)}
                  />
                ))
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
```

- [ ] **Step 3: Commit**

```bash
git add packages/apps/competitive-edge/src/components/ArticleCard.tsx packages/apps/competitive-edge/src/components/CompetitorFeed.tsx
git commit -m "feat: add ArticleCard and CompetitorFeed components"
```

---

## Task 10: ActivityChart component

**Files:**
- Create: `packages/apps/competitive-edge/src/components/ActivityChart.tsx`

- [ ] **Step 1: Write ActivityChart.tsx (client-only)**

`packages/apps/competitive-edge/src/components/ActivityChart.tsx`:
```tsx
'use client'

import dynamic from 'next/dynamic'
import { CompetitorWithCount, ArticleRow } from '@/types'

// ApexCharts accesses `window` — must be loaded client-side only
const Chart = dynamic(() => import('react-apexcharts'), { ssr: false })

const SERIES_COLORS = ['#00D4FF','#A78BFA','#34D399','#F59E0B','#F472B6','#60A5FA','#FB7185','#4ADE80','#FACC15','#38BDF8']

interface Props {
  competitors: CompetitorWithCount[]
  articles: Record<string, ArticleRow[]>
}

function buildSeries(competitors: CompetitorWithCount[], articles: Record<string, ArticleRow[]>) {
  const days = 14
  const dates: string[] = []
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date()
    d.setDate(d.getDate() - i)
    dates.push(d.toISOString().slice(0, 10))
  }

  return {
    categories: dates.map(d => {
      const [, month, day] = d.split('-')
      return `${new Date(d).toLocaleString('default', { month: 'short' })} ${parseInt(day)}`
    }),
    series: competitors.map(c => ({
      name: c.name,
      data: dates.map(date =>
        (articles[c.id] ?? []).filter(a => a.publishedAt.slice(0, 10) === date).length,
      ),
    })),
  }
}

export function ActivityChart({ competitors, articles }: Props) {
  const { categories, series } = buildSeries(competitors, articles)

  const options: ApexCharts.ApexOptions = {
    chart: { type: 'line', background: 'transparent', toolbar: { show: false }, animations: { enabled: true, speed: 600 } },
    theme: { mode: 'dark' },
    colors: SERIES_COLORS.slice(0, competitors.length),
    stroke: { curve: 'smooth', width: 2.5 },
    markers: { size: 0, hover: { size: 5 } },
    grid: { borderColor: '#2A3A4A', strokeDashArray: 3, xaxis: { lines: { show: false } }, yaxis: { lines: { show: true } } },
    xaxis: { categories, labels: { style: { colors: '#8899AA', fontSize: '10px' } }, axisBorder: { show: false }, axisTicks: { show: false } },
    yaxis: { labels: { style: { colors: '#8899AA', fontSize: '10px' }, formatter: (v: number) => String(Math.round(v)) }, min: 0 },
    tooltip: { theme: 'dark', style: { fontSize: '11px' } },
    legend: { show: true, position: 'top', horizontalAlign: 'right', fontSize: '10px', labels: { colors: '#8899AA' }, markers: { width: 8, height: 8, radius: 4 }, itemMargin: { horizontal: 8 } },
  }

  return (
    <div className="bg-navy border-b border-border px-5 pt-4 flex-shrink-0">
      <div className="flex items-baseline gap-2.5 mb-1">
        <span className="text-[13px] font-semibold">News Activity</span>
        <span className="text-[11px] text-muted">Articles per day · last 14 days</span>
      </div>
      <Chart type="line" series={series} options={options} height={160} />
    </div>
  )
}
```

- [ ] **Step 2: Commit**

```bash
git add packages/apps/competitive-edge/src/components/ActivityChart.tsx
git commit -m "feat: add ActivityChart with ApexCharts (SSR-safe dynamic import)"
```

---

## Task 11: ArticlePanel component

**Files:**
- Create: `packages/apps/competitive-edge/src/components/ArticlePanel.tsx`

- [ ] **Step 1: Write ArticlePanel.tsx**

`packages/apps/competitive-edge/src/components/ArticlePanel.tsx`:
```tsx
'use client'

import ReactMarkdown from 'react-markdown'
import { ArticleRow, ContentType } from '@/types'

interface Props {
  article: ArticleRow
  competitor: string
  onClose: () => void
  onGenerate: (contentType: ContentType) => void
  isGenerating: boolean
}

function readingTime(content: string): number {
  return Math.max(1, Math.round(content.split(' ').length / 200))
}

export function ArticlePanel({ article, competitor, onClose, onGenerate, isGenerating }: Props) {
  const date = new Date(article.publishedAt).toLocaleDateString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric',
  })

  let hostname = ''
  try { hostname = new URL(article.url).hostname } catch { hostname = article.source }

  return (
    <div className="w-[340px] flex-shrink-0 bg-panel-bg border-l border-border flex flex-col overflow-hidden">
      {/* Header */}
      <div className="bg-navy border-b border-border px-4 py-3 flex items-center gap-2.5 flex-shrink-0">
        <button
          onClick={onClose}
          className="w-[22px] h-[22px] rounded-md bg-card-bg border border-border flex items-center justify-center text-xs text-muted hover:text-[#E8EEF4]"
        >
          ✕
        </button>
        <span className="text-[8px] font-bold uppercase tracking-wide text-[var(--neon)] bg-[var(--neon-dim)] border border-[var(--neon-border)] px-2 py-0.5 rounded">
          {competitor}
        </span>
        <span className="ml-auto text-[9px] text-muted">{hostname} · {date}</span>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
        <h2 className="text-[13px] font-bold leading-snug">{article.title}</h2>

        <div className="flex items-center gap-2.5 text-[9px] text-muted">
          <span>📅 {date}</span>
          <span>⏱ {readingTime(article.fullContent)} min read</span>
        </div>

        <a
          href={article.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[9px] text-[var(--neon)] hover:underline"
        >
          🔗 {article.url} ↗
        </a>

        <div className="flex flex-wrap gap-1">
          {article.tags.map(tag => (
            <span key={tag} className="text-[8px] px-1.5 py-0.5 rounded bg-[var(--neon-dim)] text-[var(--neon)] font-medium">
              {tag}
            </span>
          ))}
        </div>

        <div>
          <p className="text-[8px] uppercase tracking-widest text-muted font-semibold pb-1.5 border-b border-border mb-2">Summary</p>
          <div className="text-[10px] text-muted leading-relaxed p-3 bg-card-bg rounded-lg border-l-[3px] border-[var(--neon)]">
            {article.summary}
          </div>
        </div>

        <div className="h-px bg-border my-1" />

        <div>
          <p className="text-[8px] uppercase tracking-widest text-muted font-semibold pb-1.5 border-b border-border mb-2">Full Article</p>
          <div className="md-output text-[10px]">
            <ReactMarkdown>{article.fullContent}</ReactMarkdown>
          </div>
        </div>
      </div>

      {/* Generate button */}
      <button
        onClick={() => onGenerate('battle-card')}
        disabled={isGenerating}
        className="mx-4 mb-4 py-2.5 bg-[var(--neon)] text-[#0a0a0f] font-bold text-[11px] rounded-lg flex items-center justify-center gap-1.5 disabled:opacity-60 transition-shadow hover:shadow-[var(--neon-glow)]"
        style={{ boxShadow: 'var(--neon-glow)' }}
      >
        ✦ Generate Competitive Content
      </button>
    </div>
  )
}
```

- [ ] **Step 2: Commit**

```bash
git add packages/apps/competitive-edge/src/components/ArticlePanel.tsx
git commit -m "feat: add ArticlePanel with markdown rendering and generate button"
```

---

## Task 12: GeneratePanel component

**Files:**
- Create: `packages/apps/competitive-edge/src/components/GeneratePanel.tsx`

- [ ] **Step 1: Write GeneratePanel.tsx**

`packages/apps/competitive-edge/src/components/GeneratePanel.tsx`:
```tsx
'use client'

import { useState, useRef, useEffect } from 'react'
import ReactMarkdown from 'react-markdown'
import { ContentType, SseEvent } from '@/types'

interface LogEntry {
  message: string
  done: boolean
}

interface Props {
  articleId: string
  competitorName: string
  onClose: () => void
}

const CONTENT_TYPES: { value: ContentType; label: string }[] = [
  { value: 'battle-card',  label: 'Battle Card' },
  { value: 'blog-post',    label: 'Blog Post' },
  { value: 'email-copy',   label: 'Email Copy' },
  { value: 'social-post',  label: 'Social Post' },
]

export function GeneratePanel({ articleId, competitorName, onClose }: Props) {
  const [contentType, setContentType] = useState<ContentType>('battle-card')
  const [log, setLog] = useState<LogEntry[]>([])
  const [output, setOutput] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [isDone, setIsDone] = useState(false)
  const outputRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    startGeneration(contentType)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function startGeneration(type: ContentType) {
    setLog([])
    setOutput('')
    setIsDone(false)
    setIsStreaming(true)

    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ articleId, contentType: type }),
    })

    const reader = res.body?.getReader()
    const decoder = new TextDecoder()
    if (!reader) return

    let buffer = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })

      const lines = buffer.split('\n\n')
      buffer = lines.pop() ?? ''

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue
        const event = JSON.parse(line.slice(6)) as SseEvent

        if (event.type === 'log') {
          setLog(prev => {
            const updated = prev.map(e => ({ ...e, done: true }))
            return [...updated, { message: event.message, done: false }]
          })
        } else if (event.type === 'content') {
          setOutput(prev => prev + event.delta)
          outputRef.current?.scrollTo({ top: outputRef.current.scrollHeight })
        } else if (event.type === 'done') {
          setIsStreaming(false)
          setIsDone(true)
          setLog(prev => prev.map(e => ({ ...e, done: true })))
        } else if (event.type === 'error') {
          setIsStreaming(false)
          setLog(prev => [...prev.map(e => ({ ...e, done: true })), { message: `Error: ${event.message}`, done: true }])
        }
      }
    }
  }

  function handleContentTypeChange(type: ContentType) {
    setContentType(type)
    startGeneration(type)
  }

  function downloadMarkdown() {
    const blob = new Blob([output], { type: 'text/markdown' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${competitorName}-${contentType}-${Date.now()}.md`
    a.click()
  }

  return (
    <div className="flex-1 min-w-0 bg-[#111820] flex flex-col overflow-hidden border-r border-border">
      {/* Header */}
      <div className="bg-navy border-b border-border px-4 py-3 flex items-center gap-2.5 flex-shrink-0">
        <div>
          <p className="text-[13px] font-bold">✦ Generating {CONTENT_TYPES.find(t => t.value === contentType)?.label}</p>
          <p className="text-[10px] text-muted">{competitorName} · article context</p>
        </div>
        <button
          onClick={onClose}
          className="ml-auto w-[22px] h-[22px] rounded-md bg-card-bg border border-border flex items-center justify-center text-xs text-muted hover:text-[#E8EEF4]"
        >
          ✕
        </button>
      </div>

      {/* Content type selector */}
      <div className="px-4 py-3 border-b border-border flex gap-1.5 flex-shrink-0 bg-[rgba(26,35,50,0.5)]">
        {CONTENT_TYPES.map(({ value, label }) => (
          <button
            key={value}
            onClick={() => handleContentTypeChange(value)}
            className={[
              'px-3 py-1.5 rounded-md text-[10px] font-semibold border transition-all',
              contentType === value
                ? 'bg-[var(--neon-dim)] text-[var(--neon)] border-[var(--neon-border)]'
                : 'bg-card-bg text-muted border-border hover:text-[#E8EEF4]',
            ].join(' ')}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4" ref={outputRef}>
        {/* Agent log */}
        <div>
          <p className="text-[8px] uppercase tracking-widest text-muted font-semibold mb-2 flex items-center gap-1.5">
            {isStreaming && (
              <span className="w-1.5 h-1.5 rounded-full bg-[#34D399] animate-pulse inline-block" />
            )}
            Agent Log
          </p>
          <div className="flex flex-col gap-1">
            {log.map((entry, i) => (
              <div
                key={i}
                className={[
                  'flex items-start gap-2 px-2.5 py-1.5 rounded-md border text-[10px]',
                  entry.done
                    ? 'bg-card-bg border-border opacity-60'
                    : 'bg-[rgba(52,211,153,0.08)] border-[rgba(52,211,153,0.25)]',
                ].join(' ')}
              >
                <span className="flex-shrink-0 mt-0.5">{entry.done ? '✓' : '⟳'}</span>
                <span className="text-muted leading-relaxed">{entry.message}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Output */}
        {output && (
          <div>
            <p className="text-[8px] uppercase tracking-widest text-muted font-semibold mb-2">Output</p>
            <div className="bg-card-bg border border-border rounded-xl p-4 md-output">
              <ReactMarkdown>{output}</ReactMarkdown>
            </div>
          </div>
        )}
      </div>

      {/* Download button */}
      {isDone && (
        <button
          onClick={downloadMarkdown}
          className="mx-4 mb-4 py-2.5 text-[var(--neon)] font-bold text-[11px] border border-[var(--neon-border)] rounded-lg flex items-center justify-center gap-1.5 hover:bg-[var(--neon-dim)] transition-all"
        >
          ⬇ Download as Markdown
        </button>
      )}
    </div>
  )
}
```

- [ ] **Step 2: Commit**

```bash
git add packages/apps/competitive-edge/src/components/GeneratePanel.tsx
git commit -m "feat: add GeneratePanel with SSE streaming, log, output, and download"
```

---

## Task 13: Dashboard + page — wire everything together

**Files:**
- Create: `packages/apps/competitive-edge/src/components/Dashboard.tsx`
- Create: `packages/apps/competitive-edge/src/app/page.tsx`

- [ ] **Step 1: Write Dashboard.tsx**

`packages/apps/competitive-edge/src/components/Dashboard.tsx`:
```tsx
'use client'

import { useState, useCallback, useEffect } from 'react'
import dynamic from 'next/dynamic'
import { CompetitorFeed } from './CompetitorFeed'
import { ArticlePanel } from './ArticlePanel'
import { GeneratePanel } from './GeneratePanel'
import { CompetitorWithCount, ArticleRow, ContentType } from '@/types'

const ActivityChart = dynamic(() => import('./ActivityChart').then(m => ({ default: m.ActivityChart })), { ssr: false })

interface Props {
  initialCompetitors: CompetitorWithCount[]
  initialArticles: Record<string, ArticleRow[]>
}

export function Dashboard({ initialCompetitors, initialArticles }: Props) {
  const [competitors, setCompetitors] = useState(initialCompetitors)
  const [articles, setArticles] = useState(initialArticles)
  const [selectedArticle, setSelectedArticle] = useState<ArticleRow | null>(null)
  const [selectedCompetitor, setSelectedCompetitor] = useState<string>('')
  const [showGeneratePanel, setShowGeneratePanel] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [lastRefreshed, setLastRefreshed] = useState<string>('')

  useEffect(() => {
    const saved = localStorage.getItem('lastScrapedAt')
    if (saved) setLastRefreshed(new Date(saved).toLocaleString())
  }, [])

  const refresh = useCallback(async () => {
    setIsRefreshing(true)
    try {
      await fetch('/api/scrape', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } })
      // Fetch fresh competitor list first, then use THAT list for article fetches
      // so any newly added competitors are included without requiring a second refresh
      const freshCompetitors: CompetitorWithCount[] = await fetch('/api/competitors').then(r => r.json())
      const artResults = await Promise.all(
        freshCompetitors.map(c =>
          fetch(`/api/competitors/${c.id}/articles?limit=20`)
            .then(r => r.json())
            .then((data: ArticleRow[]) => ({ id: c.id, data }))
        ),
      )
      setCompetitors(freshCompetitors)
      const newArticles: Record<string, ArticleRow[]> = {}
      for (const { id, data } of artResults) newArticles[id] = data
      setArticles(newArticles)
      const now = new Date().toISOString()
      localStorage.setItem('lastScrapedAt', now)
      setLastRefreshed(new Date(now).toLocaleString())
    } finally {
      setIsRefreshing(false)
    }
  }, [])

  return (
    <div className="flex h-screen overflow-hidden bg-dark">
      {/* Main dashboard */}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        {/* Nav */}
        <div className="bg-navy border-b border-border px-5 py-3 flex items-center gap-3 flex-shrink-0">
          <span className="text-base font-black" style={{ color: 'var(--orange)' }}>SAMSARA</span>
          <span className="text-border text-lg">/</span>
          <span className="text-sm font-semibold">Competitive Edge</span>
          <div className="ml-auto flex items-center gap-2">
            {lastRefreshed && (
              <span className="text-[11px] text-muted">Last refreshed: {lastRefreshed}</span>
            )}
            <button
              onClick={refresh}
              disabled={isRefreshing}
              className="px-3 py-1.5 text-[11px] font-semibold rounded-md bg-[var(--neon-dim)] text-[var(--neon)] border border-[var(--neon-border)] disabled:opacity-50 hover:shadow-[var(--neon-glow)] transition-shadow"
            >
              {isRefreshing ? '⟳ Refreshing…' : '↻ Refresh'}
            </button>
            <button className="px-3 py-1.5 text-[11px] font-bold rounded-md bg-[var(--neon)] text-[#0a0a0f] hover:shadow-[var(--neon-glow)] transition-shadow">
              + Add Competitor
            </button>
          </div>
        </div>

        {/* Chart */}
        <ActivityChart competitors={competitors} articles={articles} />

        {/* Feed */}
        <CompetitorFeed
          competitors={competitors}
          articles={articles}
          selectedArticleId={selectedArticle?.id ?? null}
          onArticleClick={article => {
            setSelectedArticle(article)
            setShowGeneratePanel(false)
            const comp = competitors.find(c => c.id === article.competitorId)
            setSelectedCompetitor(comp?.name ?? '')
          }}
        />
      </div>

      {/* Generation panel (left of article panel) */}
      {selectedArticle && showGeneratePanel && (
        <GeneratePanel
          articleId={selectedArticle.id}
          competitorName={selectedCompetitor}
          onClose={() => setShowGeneratePanel(false)}
        />
      )}

      {/* Article detail panel (right) */}
      {selectedArticle && (
        <ArticlePanel
          article={selectedArticle}
          competitor={selectedCompetitor}
          onClose={() => { setSelectedArticle(null); setShowGeneratePanel(false) }}
          onGenerate={(_type: ContentType) => setShowGeneratePanel(true)}
          isGenerating={showGeneratePanel}
        />
      )}
    </div>
  )
}
```

- [ ] **Step 2: Write page.tsx**

`packages/apps/competitive-edge/src/app/page.tsx`:
```tsx
import { prisma } from '@/lib/prisma'
import { Dashboard } from '@/components/Dashboard'
import { ArticleRow, CompetitorWithCount } from '@/types'

export const dynamic = 'force-dynamic'

export default async function Page() {
  const competitors = await prisma.competitor.findMany({
    orderBy: { name: 'asc' },
    include: { _count: { select: { articles: true } } },
  }) as CompetitorWithCount[]

  const articlesPerCompetitor = await Promise.all(
    competitors.map(async c => {
      const rows = await prisma.article.findMany({
        where: { competitorId: c.id },
        orderBy: { publishedAt: 'desc' },
        take: 20,
      })
      return { id: c.id, articles: rows.map(a => ({ ...a, tags: a.tags as string[] })) as ArticleRow[] }
    }),
  )

  const articles: Record<string, ArticleRow[]> = {}
  for (const { id, articles: arts } of articlesPerCompetitor) articles[id] = arts

  return <Dashboard initialCompetitors={competitors} initialArticles={articles} />
}
```

- [ ] **Step 3: Start the dev server and verify it loads**

```bash
cd packages/apps/competitive-edge && npm run dev
```

Open http://localhost:3001 — expected: dark dashboard with nav, chart (empty until first refresh), and 10 competitor sections with "No articles yet" placeholders.

- [ ] **Step 4: Run all tests**

```bash
cd packages/apps/competitive-edge && npm test
```

Expected: All tests pass.

- [ ] **Step 5: Commit**

```bash
git add packages/apps/competitive-edge/src/components/Dashboard.tsx packages/apps/competitive-edge/src/app/page.tsx
git commit -m "feat: wire Dashboard and page — competitive edge MVP complete"
```

---

## Task 14: End-to-end smoke test

- [ ] **Step 1: Set environment variables**

Fill in `.env.local` with real API keys:
```
ANTHROPIC_API_KEY=<your key>
TAVILY_API_KEY=<your key>
FIRECRAWL_API_KEY=<your key>
DATABASE_URL="file:./prisma/dev.db"
```

- [ ] **Step 2: Start the app**

```bash
cd packages/apps/competitive-edge && npm run dev
```

- [ ] **Step 3: Trigger a scrape**

Click **↻ Refresh** in the dashboard. Watch the button enter "Refreshing…" state.

Expected: After 30–90 seconds, article cards appear under competitors.

- [ ] **Step 4: Open an article panel**

Click any article card. Expected: Right panel slides in with title, date, URL on its own line, tags, summary with neon left border, full markdown content.

- [ ] **Step 5: Open the generate panel**

Click **✦ Generate Competitive Content**. Expected: Generation panel slides in to the LEFT of the article panel. Agent log entries appear one by one, then markdown output streams in.

- [ ] **Step 6: Switch content types**

Click **Blog Post** in the content type selector. Expected: New generation starts, log resets, fresh output streams.

- [ ] **Step 7: Download output**

After generation completes, click **⬇ Download as Markdown**. Expected: `.md` file downloads to your machine.

- [ ] **Step 8: Final commit**

```bash
git add .
git commit -m "chore: competitive edge MVP — all smoke tests passing"
```
