'use client'

import { useState, useRef, useEffect } from 'react'
import ReactMarkdown from 'react-markdown'
import { ContentType, SseEvent } from '@/types'

interface LogEntry {
  message: string
  done: boolean
}

interface Props {
  articleId: string
  competitorName: string
  onClose: () => void
}

const CONTENT_TYPES: { value: ContentType; label: string }[] = [
  { value: 'battle-card',  label: 'Battle Card' },
  { value: 'blog-post',    label: 'Blog Post' },
  { value: 'email-copy',   label: 'Email Copy' },
  { value: 'social-post',  label: 'Social Post' },
]

export function GeneratePanel({ articleId, competitorName, onClose }: Props) {
  const [contentType, setContentType] = useState<ContentType>('battle-card')
  const [log, setLog] = useState<LogEntry[]>([])
  const [output, setOutput] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const [isDone, setIsDone] = useState(false)
  const outputRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    startGeneration(contentType)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function startGeneration(type: ContentType) {
    setLog([])
    setOutput('')
    setIsDone(false)
    setIsStreaming(true)

    const res = await fetch('/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ articleId, contentType: type }),
    })

    const reader = res.body?.getReader()
    const decoder = new TextDecoder()
    if (!reader) return

    let buffer = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })

      const lines = buffer.split('\n\n')
      buffer = lines.pop() ?? ''

      for (const line of lines) {
        if (!line.startsWith('data: ')) continue
        const event = JSON.parse(line.slice(6)) as SseEvent

        if (event.type === 'log') {
          setLog(prev => {
            const updated = prev.map(e => ({ ...e, done: true }))
            return [...updated, { message: event.message, done: false }]
          })
        } else if (event.type === 'content') {
          setOutput(prev => prev + event.delta)
          outputRef.current?.scrollTo({ top: outputRef.current.scrollHeight })
        } else if (event.type === 'done') {
          setIsStreaming(false)
          setIsDone(true)
          setLog(prev => prev.map(e => ({ ...e, done: true })))
        } else if (event.type === 'error') {
          setIsStreaming(false)
          setLog(prev => [...prev.map(e => ({ ...e, done: true })), { message: `Error: ${event.message}`, done: true }])
        }
      }
    }
  }

  function handleContentTypeChange(type: ContentType) {
    setContentType(type)
    startGeneration(type)
  }

  function downloadMarkdown() {
    const blob = new Blob([output], { type: 'text/markdown' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${competitorName}-${contentType}-${Date.now()}.md`
    a.click()
  }

  return (
    <div className="flex-1 min-w-0 bg-[#111820] flex flex-col overflow-hidden border-r border-border">
      {/* Header */}
      <div className="bg-navy border-b border-border px-4 py-3 flex items-center gap-2.5 flex-shrink-0">
        <div>
          <p className="text-[13px] font-bold">✦ Generating {CONTENT_TYPES.find(t => t.value === contentType)?.label}</p>
          <p className="text-[10px] text-muted">{competitorName} · article context</p>
        </div>
        <button
          onClick={onClose}
          className="ml-auto w-[22px] h-[22px] rounded-md bg-card-bg border border-border flex items-center justify-center text-xs text-muted hover:text-[#E8EEF4]"
        >
          ✕
        </button>
      </div>

      {/* Content type selector */}
      <div className="px-4 py-3 border-b border-border flex gap-1.5 flex-shrink-0 bg-[rgba(26,35,50,0.5)]">
        {CONTENT_TYPES.map(({ value, label }) => (
          <button
            key={value}
            onClick={() => handleContentTypeChange(value)}
            className={[
              'px-3 py-1.5 rounded-md text-[10px] font-semibold border transition-all',
              contentType === value
                ? 'bg-[var(--neon-dim)] text-[var(--neon)] border-[var(--neon-border)]'
                : 'bg-card-bg text-muted border-border hover:text-[#E8EEF4]',
            ].join(' ')}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4" ref={outputRef}>
        {/* Agent log */}
        <div>
          <p className="text-[8px] uppercase tracking-widest text-muted font-semibold mb-2 flex items-center gap-1.5">
            {isStreaming && (
              <span className="w-1.5 h-1.5 rounded-full bg-[#34D399] animate-pulse inline-block" />
            )}
            Agent Log
          </p>
          <div className="flex flex-col gap-1">
            {log.map((entry, i) => (
              <div
                key={i}
                className={[
                  'flex items-start gap-2 px-2.5 py-1.5 rounded-md border text-[10px]',
                  entry.done
                    ? 'bg-card-bg border-border opacity-60'
                    : 'bg-[rgba(52,211,153,0.08)] border-[rgba(52,211,153,0.25)]',
                ].join(' ')}
              >
                <span className="flex-shrink-0 mt-0.5">{entry.done ? '✓' : '⟳'}</span>
                <span className="text-muted leading-relaxed">{entry.message}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Output */}
        {output && (
          <div>
            <p className="text-[8px] uppercase tracking-widest text-muted font-semibold mb-2">Output</p>
            <div className="bg-card-bg border border-border rounded-xl p-4 md-output">
              <ReactMarkdown>{output}</ReactMarkdown>
            </div>
          </div>
        )}
      </div>

      {/* Download button */}
      {isDone && (
        <button
          onClick={downloadMarkdown}
          className="mx-4 mb-4 py-2.5 text-[var(--neon)] font-bold text-[11px] border border-[var(--neon-border)] rounded-lg flex items-center justify-center gap-1.5 hover:bg-[var(--neon-dim)] transition-all"
        >
          ⬇ Download as Markdown
        </button>
      )}
    </div>
  )
}
