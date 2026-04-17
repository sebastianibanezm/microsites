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
