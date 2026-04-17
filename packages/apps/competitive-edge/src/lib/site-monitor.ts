import Anthropic from '@anthropic-ai/sdk'
import FirecrawlApp from '@mendable/firecrawl-js'
import { prisma } from './prisma'

function getAnthropicClient() {
  return new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })
}

function getFirecrawlClient() {
  return new FirecrawlApp({ apiKey: process.env.FIRECRAWL_API_KEY ?? '' })
}

// Bigram-based similarity diff (0 = identical, 1 = completely different)
export function diffPercentage(a: string, b: string): number {
  if (a === b) return 0
  const getBigrams = (s: string): Set<string> => {
    const set = new Set<string>()
    for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2))
    return set
  }
  const bigramsA = getBigrams(a)
  const bigramsB = getBigrams(b)
  if (bigramsA.size === 0 && bigramsB.size === 0) return 0
  if (bigramsA.size === 0 || bigramsB.size === 0) return 1
  let shared = 0
  for (const bg of bigramsA) if (bigramsB.has(bg)) shared++
  const similarity = (2 * shared) / (bigramsA.size + bigramsB.size)
  return 1 - similarity
}

export function hasSignificantChange(prev: string, next: string, threshold = 0.10): boolean {
  return diffPercentage(prev, next) > threshold
}

async function summarizeDiff(prev: string, next: string, pageUrl: string): Promise<string> {
  const anthropic = getAnthropicClient()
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
  const firecrawl = getFirecrawlClient()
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

      await prisma.article.create({
        data: {
          competitorId,
          title: `Site change detected: ${pageUrl}`,
          url: `${pageUrl}#snapshot-${Date.now()}`,
          summary: diffSummary,
          fullContent: markdown,
          tags: JSON.stringify(['positioning', 'site-change']),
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
