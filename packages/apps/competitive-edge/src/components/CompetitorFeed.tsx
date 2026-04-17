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
