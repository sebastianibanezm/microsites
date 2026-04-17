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
        { id: 'a1', competitorId: 'c1', title: 'Test article', url: 'https://example.com', summary: 'Summary', fullContent: 'Content', tags: '["ai","funding"]', publishedAt: new Date(), scrapedAt: new Date(), source: 'tavily' },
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
