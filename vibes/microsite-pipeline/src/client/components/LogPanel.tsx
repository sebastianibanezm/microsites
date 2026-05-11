import React, { useEffect, useRef, useState } from 'react';
import { getLogs, getStatus, LogEntry, JobStatus } from '../api';

const STEP_ORDER = [
  'account_plan_analysis', 'web_research', 'company_report',
  'hero_image', 'exec_quote', 'customer_quote', 'case_studies',
  'logo_compositing', 'cta_selection', 'copy_generation',
  'image_selection', 'build_trigger',
];

interface Props {
  jobId: string | null;
  onClose: () => void;
}

function levelColor(level: LogEntry['level']): string {
  if (level === 'success') return '#2dd4bf';
  if (level === 'error') return '#f43f5e';
  if (level === 'warn') return '#f59e0b';
  return '#8888aa';
}

function stepBorderColor(entries: LogEntry[], stepKey: string, currentStep: string | null): string {
  if (entries.some(l => l.level === 'error')) return '#f43f5e';
  if (entries.some(l => l.level === 'success')) return '#2dd4bf';
  if (currentStep === stepKey) return '#7c3aed';
  return '#2e2e52';
}

function stepHeaderColor(entries: LogEntry[], stepKey: string, currentStep: string | null): string {
  if (entries.some(l => l.level === 'error')) return '#f43f5e';
  if (entries.some(l => l.level === 'success')) return '#2dd4bf';
  if (currentStep === stepKey) return '#a78bfa';
  return '#4a4a6a';
}

function formatDownload(logs: LogEntry[]): string {
  return logs.map(l => {
    const time = new Date(l.timestamp).toLocaleTimeString();
    const lvl = l.level.toUpperCase().padEnd(7);
    return `[${time}] [${lvl}] [${l.step}] ${l.message}`;
  }).join('\n');
}

const MAX_POLL_ERRORS = 5;

export default function LogPanel({ jobId, onClose }: Props) {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [status, setStatus] = useState<JobStatus | null>(null);
  const [pollError, setPollError] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const userScrolledUp = useRef(false);

  useEffect(() => {
    if (!jobId) return;
    setLogs([]); setStatus(null); setPollError(false); userScrolledUp.current = false;

    let active = true;
    let errorCount = 0;
    async function poll() {
      const [s, l] = await Promise.all([
        getStatus(jobId!).catch(() => null),
        getLogs(jobId!).catch(() => null),
      ]);
      if (!active) return;
      if (s === null || l === null) {
        errorCount++;
        if (errorCount >= MAX_POLL_ERRORS) { setPollError(true); clearInterval(interval); }
        // Continue with whichever response succeeded
        if (s === null && l === null) return;
      } else {
        errorCount = 0;
      }
      if (s) setStatus(s);
      // Preserve stale logs on partial failure — empty array means no new entries
      if (l && l.length) setLogs(l);
      if (s && (s.status === 'completed' || s.status === 'failed')) clearInterval(interval);
    }

    const initialTimer = setTimeout(poll, 0);
    const interval = setInterval(poll, 3000);
    return () => { active = false; clearTimeout(initialTimer); clearInterval(interval); };
  }, [jobId]);

  useEffect(() => {
    if (userScrolledUp.current) return;
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [logs]);

  if (!jobId) return null;

  const grouped = STEP_ORDER.map(key => ({
    key,
    entries: logs.filter(l => l.step === key),
  })).filter(g => g.entries.length > 0);

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    userScrolledUp.current = el.scrollTop + el.clientHeight < el.scrollHeight - 20;
  }

  function handleDownload() {
    const text = formatDownload(logs);
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${jobId}-logs.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const currentStep = status?.current_step ?? null;

  return (
    <div style={{ position: 'fixed', top: 52, right: 420, width: 380, bottom: 0, background: '#05050f', borderLeft: '1px solid #1e1e35', display: 'flex', flexDirection: 'column', zIndex: 99 }}>
      <div style={{ padding: '12px 16px', borderBottom: '1px solid #1e1e35', display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: '#a78bfa', flex: 1 }}>Execution Log</span>
        <button onClick={handleDownload} style={{ background: '#1e1e35', border: 'none', color: '#8888aa', fontSize: 11, padding: '3px 10px', borderRadius: 4, cursor: 'pointer' }}>↓ Download</button>
        <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#4a4a6a', fontSize: 18, cursor: 'pointer' }}>✕</button>
      </div>

      <div ref={scrollRef} onScroll={handleScroll} style={{ flex: 1, overflowY: 'auto', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {grouped.map(({ key, entries }) => {
          const borderColor = stepBorderColor(entries, key, currentStep);
          const headerColor = stepHeaderColor(entries, key, currentStep);
          const isRunning = currentStep === key && !entries.some(l => l.level === 'success' || l.level === 'error');
          return (
            <div key={key} style={{ borderLeft: `2px solid ${borderColor}`, paddingLeft: 10 }}>
              <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: '.06em', color: headerColor, marginBottom: 4 }}>
                <span>{key}</span>{isRunning ? <span> ···</span> : null}
              </div>
              {entries.map((l, i) => (
                <div key={i} style={{ display: 'flex', gap: 10, fontFamily: 'monospace', fontSize: 10, lineHeight: 1.7 }}>
                  <span style={{ color: '#2e2e52', flexShrink: 0 }}>{new Date(l.timestamp).toLocaleTimeString()}</span>
                  <span style={{ color: levelColor(l.level) }}>{l.message}</span>
                </div>
              ))}
            </div>
          );
        })}
        {pollError && (
          <div style={{ color: '#f43f5e', fontSize: 11, fontFamily: 'monospace' }}>Unable to reach server — polling stopped.</div>
        )}
        {!pollError && grouped.length === 0 && (
          <div style={{ color: '#2e2e52', fontSize: 11, fontFamily: 'monospace' }}>Waiting for logs…</div>
        )}
      </div>
    </div>
  );
}
