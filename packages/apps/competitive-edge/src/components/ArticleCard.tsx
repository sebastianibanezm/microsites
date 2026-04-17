'use client'

import { ArticleRow } from '@/types'

interface Props {
  article: ArticleRow
  isActive: boolean
  onClick: () => void
}

export function ArticleCard({ article, isActive, onClick }: Props) {
  const isSiteChange = article.source === 'site-monitor'
  const date = new Date(article.publishedAt).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric',
  })

  return (
    <div
      onClick={onClick}
      className={[
        'flex-shrink-0 min-w-[180px] max-w-[200px] rounded-xl p-3 cursor-pointer',
        'border transition-all duration-150',
        isActive
          ? 'border-[var(--neon)] bg-[rgba(0,212,255,0.06)]'
          : isSiteChange
          ? 'border-[rgba(0,212,255,0.35)] bg-card-bg hover:border-[var(--neon)] hover:-translate-y-px'
          : 'border-border bg-card-bg hover:border-[var(--neon)] hover:-translate-y-px',
      ].join(' ')}
      style={{ boxShadow: isActive ? 'var(--neon-glow)' : undefined }}
    >
      <p
        className={[
          'text-[11px] font-semibold leading-snug mb-1',
          isSiteChange ? 'text-[var(--neon)]' : 'text-[#E8EEF4]',
        ].join(' ')}
      >
        {isSiteChange ? '⚡ ' : ''}{article.title}
      </p>
      <p className="text-[9px] text-muted mb-1.5">
        {date} · {article.source === 'site-monitor' ? 'Site Monitor' : new URL(article.url).hostname}
      </p>
      <div className="flex flex-wrap gap-1">
        {article.tags.slice(0, 3).map(tag => (
          <span
            key={tag}
            className="text-[8px] px-1.5 py-0.5 rounded font-medium bg-[var(--neon-dim)] text-[var(--neon)]"
          >
            {tag}
          </span>
        ))}
      </div>
    </div>
  )
}
