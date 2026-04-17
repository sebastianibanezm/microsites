export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { scrapeCompetitor } from '@/lib/scraper'
import { monitorCompetitorSite } from '@/lib/site-monitor'
import type { ScrapeResult } from '@/types'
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
