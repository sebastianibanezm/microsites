'use client'

import { useState, useCallback, useEffect } from 'react'
import dynamic from 'next/dynamic'
import { CompetitorFeed } from './CompetitorFeed'
import { ArticlePanel } from './ArticlePanel'
import { GeneratePanel } from './GeneratePanel'
import { CompetitorWithCount, ArticleRow, ContentType } from '@/types'

const ActivityChart = dynamic(() => import('./ActivityChart').then(m => ({ default: m.ActivityChart })), { ssr: false })

interface Props {
  initialCompetitors: CompetitorWithCount[]
  initialArticles: Record<string, ArticleRow[]>
}

export function Dashboard({ initialCompetitors, initialArticles }: Props) {
  const [competitors, setCompetitors] = useState(initialCompetitors)
  const [articles, setArticles] = useState(initialArticles)
  const [selectedArticle, setSelectedArticle] = useState<ArticleRow | null>(null)
  const [selectedCompetitor, setSelectedCompetitor] = useState<string>('')
  const [showGeneratePanel, setShowGeneratePanel] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [lastRefreshed, setLastRefreshed] = useState<string>('')

  useEffect(() => {
    const saved = localStorage.getItem('lastScrapedAt')
    if (saved) setLastRefreshed(new Date(saved).toLocaleString())
  }, [])

  const refresh = useCallback(async () => {
    setIsRefreshing(true)
    try {
      await fetch('/api/scrape', { method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json' } })
      const freshCompetitors: CompetitorWithCount[] = await fetch('/api/competitors').then(r => r.json())
      const artResults = await Promise.all(
        freshCompetitors.map(c =>
          fetch(`/api/competitors/${c.id}/articles?limit=20`)
            .then(r => r.json())
            .then((data: ArticleRow[]) => ({ id: c.id, data }))
        ),
      )
      setCompetitors(freshCompetitors)
      const newArticles: Record<string, ArticleRow[]> = {}
      for (const { id, data } of artResults) newArticles[id] = data
      setArticles(newArticles)
      const now = new Date().toISOString()
      localStorage.setItem('lastScrapedAt', now)
      setLastRefreshed(new Date(now).toLocaleString())
    } finally {
      setIsRefreshing(false)
    }
  }, [])

  return (
    <div className="flex h-screen overflow-hidden bg-dark">
      {/* Main dashboard */}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        {/* Nav */}
        <div className="bg-navy border-b border-border px-5 py-3 flex items-center gap-3 flex-shrink-0">
          <span className="text-base font-black" style={{ color: 'var(--orange)' }}>SAMSARA</span>
          <span className="text-border text-lg">/</span>
          <span className="text-sm font-semibold">Competitive Edge</span>
          <div className="ml-auto flex items-center gap-2">
            {lastRefreshed && (
              <span className="text-[11px] text-muted">Last refreshed: {lastRefreshed}</span>
            )}
            <button
              onClick={refresh}
              disabled={isRefreshing}
              className="px-3 py-1.5 text-[11px] font-semibold rounded-md bg-[var(--neon-dim)] text-[var(--neon)] border border-[var(--neon-border)] disabled:opacity-50 hover:shadow-[var(--neon-glow)] transition-shadow"
            >
              {isRefreshing ? '⟳ Refreshing…' : '↻ Refresh'}
            </button>
            <button className="px-3 py-1.5 text-[11px] font-bold rounded-md bg-[var(--neon)] text-[#0a0a0f] hover:shadow-[var(--neon-glow)] transition-shadow">
              + Add Competitor
            </button>
          </div>
        </div>

        {/* Chart */}
        <ActivityChart competitors={competitors} articles={articles} />

        {/* Feed */}
        <CompetitorFeed
          competitors={competitors}
          articles={articles}
          selectedArticleId={selectedArticle?.id ?? null}
          onArticleClick={article => {
            setSelectedArticle(article)
            setShowGeneratePanel(false)
            const comp = competitors.find(c => c.id === article.competitorId)
            setSelectedCompetitor(comp?.name ?? '')
          }}
        />
      </div>

      {/* Generation panel (left of article panel) */}
      {selectedArticle && showGeneratePanel && (
        <GeneratePanel
          articleId={selectedArticle.id}
          competitorName={selectedCompetitor}
          onClose={() => setShowGeneratePanel(false)}
        />
      )}

      {/* Article detail panel (right) */}
      {selectedArticle && (
        <ArticlePanel
          article={selectedArticle}
          competitor={selectedCompetitor}
          onClose={() => { setSelectedArticle(null); setShowGeneratePanel(false) }}
          onGenerate={(_type: ContentType) => setShowGeneratePanel(true)}
          isGenerating={showGeneratePanel}
        />
      )}
    </div>
  )
}
