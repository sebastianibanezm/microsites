import Anthropic from '@anthropic-ai/sdk'
import FirecrawlApp from '@mendable/firecrawl-js'
import { tavily } from '@tavily/core'
import pLimit from 'p-limit'
import { prisma } from './prisma'

// Lazy-initialized clients — avoids throwing at import time when env vars are absent
let _anthropic: Anthropic | undefined
let _firecrawl: FirecrawlApp | undefined
let _tavilyClient: ReturnType<typeof tavily> | undefined

function getAnthropic(): Anthropic {
  if (!_anthropic) _anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
  return _anthropic
}

function getFirecrawl(): FirecrawlApp {
  if (!_firecrawl) _firecrawl = new FirecrawlApp({ apiKey: process.env.FIRECRAWL_API_KEY ?? '' })
  return _firecrawl
}

function getTavily(): ReturnType<typeof tavily> {
  if (!_tavilyClient) _tavilyClient = tavily({ apiKey: process.env.TAVILY_API_KEY ?? '' })
  return _tavilyClient
}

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
  const response = await getAnthropic().messages.create({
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

  const searchResult = await getTavily().search(buildSearchQuery(competitorName), {
    maxResults: 10,
    searchDepth: 'advanced',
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

  let added = 0
  await Promise.allSettled(
    newUrls.map(url =>
      limit(async () => {
        const tavilyResult = searchResult.results.find((r: { url: string; title?: string; content?: string; publishedDate?: string }) => r.url === url)

        let fullContent = tavilyResult?.content ?? ''
        try {
          const scraped = await getFirecrawl().scrapeUrl(url, { formats: ['markdown'] })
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
              tags: JSON.stringify(tags), // SQLite stores as TEXT
              publishedAt: tavilyResult?.publishedDate
                ? new Date(tavilyResult.publishedDate)
                : new Date(),
              source: 'tavily',
            },
          })
          added++
        } catch {
          // unique constraint violation — skip
        }
      }),
    ),
  )

  return added
}
