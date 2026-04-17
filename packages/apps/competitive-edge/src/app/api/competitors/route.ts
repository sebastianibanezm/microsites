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

  scrapeCompetitor(competitor.id, competitor.name).catch(console.error)
  monitorCompetitorSite(competitor.id, competitor.website).catch(console.error)

  return NextResponse.json(competitor, { status: 201 })
}
