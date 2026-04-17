import { prisma } from '@/lib/prisma'
import { Dashboard } from '@/components/Dashboard'
import { ArticleRow, CompetitorWithCount } from '@/types'

export const dynamic = 'force-dynamic'

export default async function Page() {
  const rawCompetitors = await prisma.competitor.findMany({
    orderBy: { name: 'asc' },
    include: { _count: { select: { articles: true } } },
  })

  const competitors: CompetitorWithCount[] = rawCompetitors.map(c => ({
    ...c,
    addedAt: c.addedAt.toISOString(),
  }))

  const articlesPerCompetitor = await Promise.all(
    competitors.map(async c => {
      const rows = await prisma.article.findMany({
        where: { competitorId: c.id },
        orderBy: { publishedAt: 'desc' },
        take: 20,
      })
      return {
        id: c.id,
        articles: rows.map(a => ({
          ...a,
          tags: JSON.parse(a.tags as string) as string[],
          publishedAt: a.publishedAt.toISOString(),
          scrapedAt: a.scrapedAt.toISOString(),
          addedAt: undefined,
        })) as ArticleRow[],
      }
    }),
  )

  const articles: Record<string, ArticleRow[]> = {}
  for (const { id, articles: arts } of articlesPerCompetitor) articles[id] = arts

  return <Dashboard initialCompetitors={competitors} initialArticles={articles} />
}
