export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { prisma } from '@/lib/prisma'
import { generateContent, formatSse } from '@/lib/content-generator'
import type { ContentType } from '@/types'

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
