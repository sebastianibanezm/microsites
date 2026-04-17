'use client'

import ReactMarkdown from 'react-markdown'
import { ArticleRow, ContentType } from '@/types'

interface Props {
  article: ArticleRow
  competitor: string
  onClose: () => void
  onGenerate: (contentType: ContentType) => void
  isGenerating: boolean
}

function readingTime(content: string): number {
  return Math.max(1, Math.round(content.split(' ').length / 200))
}

export function ArticlePanel({ article, competitor, onClose, onGenerate, isGenerating }: Props) {
  const date = new Date(article.publishedAt).toLocaleDateString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric',
  })

  let hostname = ''
  try { hostname = new URL(article.url).hostname } catch { hostname = article.source }

  return (
    <div className="w-[340px] flex-shrink-0 bg-panel-bg border-l border-border flex flex-col overflow-hidden">
      {/* Header */}
      <div className="bg-navy border-b border-border px-4 py-3 flex items-center gap-2.5 flex-shrink-0">
        <button
          onClick={onClose}
          className="w-[22px] h-[22px] rounded-md bg-card-bg border border-border flex items-center justify-center text-xs text-muted hover:text-[#E8EEF4]"
        >
          ✕
        </button>
        <span className="text-[8px] font-bold uppercase tracking-wide text-[var(--neon)] bg-[var(--neon-dim)] border border-[var(--neon-border)] px-2 py-0.5 rounded">
          {competitor}
        </span>
        <span className="ml-auto text-[9px] text-muted">{hostname} · {date}</span>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3">
        <h2 className="text-[13px] font-bold leading-snug">{article.title}</h2>

        <div className="flex items-center gap-2.5 text-[9px] text-muted">
          <span>📅 {date}</span>
          <span>⏱ {readingTime(article.fullContent)} min read</span>
        </div>

        <a
          href={article.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[9px] text-[var(--neon)] hover:underline"
        >
          🔗 {article.url} ↗
        </a>

        <div className="flex flex-wrap gap-1">
          {article.tags.map(tag => (
            <span key={tag} className="text-[8px] px-1.5 py-0.5 rounded bg-[var(--neon-dim)] text-[var(--neon)] font-medium">
              {tag}
            </span>
          ))}
        </div>

        <div>
          <p className="text-[8px] uppercase tracking-widest text-muted font-semibold pb-1.5 border-b border-border mb-2">Summary</p>
          <div className="text-[10px] text-muted leading-relaxed p-3 bg-card-bg rounded-lg border-l-[3px] border-[var(--neon)]">
            {article.summary}
          </div>
        </div>

        <div className="h-px bg-border my-1" />

        <div>
          <p className="text-[8px] uppercase tracking-widest text-muted font-semibold pb-1.5 border-b border-border mb-2">Full Article</p>
          <div className="md-output text-[10px]">
            <ReactMarkdown>{article.fullContent}</ReactMarkdown>
          </div>
        </div>
      </div>

      {/* Generate button */}
      <button
        onClick={() => onGenerate('battle-card')}
        disabled={isGenerating}
        className="mx-4 mb-4 py-2.5 bg-[var(--neon)] text-[#0a0a0f] font-bold text-[11px] rounded-lg flex items-center justify-center gap-1.5 disabled:opacity-60 transition-shadow hover:shadow-[var(--neon-glow)]"
        style={{ boxShadow: 'var(--neon-glow)' }}
      >
        ✦ Generate Competitive Content
      </button>
    </div>
  )
}
