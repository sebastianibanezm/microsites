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
    articles.map(a => ({ ...a, tags: JSON.parse(a.tags as string) as string[] })),
  )
}
