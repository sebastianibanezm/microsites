import React, { useEffect, useState } from 'react';
import { getStatus, getLogs, JobStatus, LogEntry } from '../api';

interface Props {
  jobId: string | null;
  onClose: () => void;
  onToggleLogs?: () => void;
  logsOpen?: boolean;
}

const STEPS = [
  { group: 'Step 1 — Parallel', key: 'account_plan_analysis', name: 'Account Plan Analysis' },
  { group: 'Step 1 — Parallel', key: 'web_research', name: 'Web Research' },
  { group: 'Step 2', key: 'company_report', name: 'Company Report' },
  { group: 'Step 3 — Parallel', key: 'hero_image', name: 'Hero Image' },
  { group: 'Step 3 — Parallel', key: 'exec_quote', name: 'Exec Quote' },
  { group: 'Step 3 — Parallel', key: 'customer_quote', name: 'Customer Quote' },
  { group: 'Step 3 — Parallel', key: 'case_studies', name: 'Case Studies' },
  { group: 'Step 3 — Parallel', key: 'logo_compositing', name: 'Logo Compositing' },
  { group: 'Step 3 — Parallel', key: 'cta_selection', name: 'CTA Selection' },
  { group: 'Step 4', key: 'copy_generation', name: 'Copy Generation' },
  { group: 'Step 5', key: 'image_selection', name: 'Image Selection' },
  { group: 'Step 6', key: 'build_trigger', name: 'Build Trigger' },
];

function deriveState(key: string, logs: LogEntry[], currentStep: string | null): 'done' | 'running' | 'failed' | 'pending' {
  if (logs.some(l => l.step === key && l.level === 'error')) return 'failed';
  if (logs.some(l => l.step === key && l.level === 'success')) return 'done';
  if (currentStep === key) return 'running';
  return 'pending';
}

export default function JobDrawer({ jobId, onClose, onToggleLogs, logsOpen }: Props) {
  const [status, setStatus] = useState<JobStatus | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!jobId) return;
    setStatus(null); setLogs([]); setExpanded({}); setLoaded(false);

    let active = true;
    async function poll() {
      const [s, l] = await Promise.all([
        getStatus(jobId!).catch(() => null),
        getLogs(jobId!).catch(() => [] as LogEntry[]),
      ]);
      if (!active) return;
      if (s) setStatus(s);
      if (l.length) setLogs(l);
      setLoaded(true);
      if (s && (s.status === 'completed' || s.status === 'failed')) clearInterval(interval);
    }

    const initialTimer = setTimeout(poll, 0);
    const interval = setInterval(poll, 3000);
    return () => { active = false; clearTimeout(initialTimer); clearInterval(interval); };
  }, [jobId]);

  if (!jobId) return null;

  const groups = [...new Set(STEPS.map(s => s.group))];

  return (
    <div style={{ position: 'fixed', top: 52, right: 0, width: 420, bottom: 0, background: '#0d0d1f', borderLeft: '1px solid #1e1e35', display: 'flex', flexDirection: 'column', zIndex: 100 }}>
      <div style={{ padding: '18px 20px', borderBottom: '1px solid #1e1e35', display: 'flex', alignItems: 'flex-start', gap: 12, flexShrink: 0 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: '#ffffff' }}>{jobId}</div>
          <div style={{ fontSize: 11, color: '#4a4a6a', marginTop: 3 }}>{status?.status ?? 'loading…'}</div>
        </div>
        {onToggleLogs && (
          <button
            onClick={onToggleLogs}
            style={{
              background: logsOpen ? '#2a1a4e' : '#1a0a2e',
              border: `1px solid ${logsOpen ? '#7c3aed' : '#3a1a5e'}`,
              color: '#a78bfa',
              fontSize: 11,
              fontWeight: 600,
              padding: '3px 10px',
              borderRadius: 4,
              cursor: 'pointer',
            }}
          >
            Logs {logsOpen ? '←' : '→'}
          </button>
        )}
        <button onClick={onClose} style={{ background: 'none', border: 'none', color: '#4a4a6a', fontSize: 18, cursor: 'pointer' }}>✕</button>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: '16px 18px', display: 'flex', flexDirection: 'column', gap: 5 }}>
        {loaded && groups.map(group => (
          <React.Fragment key={group}>
            <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase', color: '#2e2e52', padding: '8px 2px 4px' }}>{group}</div>
            {STEPS.filter(s => s.group === group).map((step, idx) => {
              const state = deriveState(step.key, logs, status?.current_step ?? null);
              const stepLogs = logs.filter(l => l.step === step.key);
              const isExp = expanded[step.key];
              const iconColor = state === 'done' ? '#2dd4bf' : state === 'running' ? '#ffffff' : state === 'failed' ? '#f43f5e' : '#2e2e52';
              const iconBg = state === 'done' ? '#0d2020' : state === 'running' ? '#1a0a2e' : state === 'failed' ? '#1e0a12' : '#0f0f1e';
              const iconBorder = state === 'done' ? '#2dd4bf55' : state === 'running' ? '#7c3aed55' : state === 'failed' ? '#f43f5e55' : '#1e1e35';

              return (
                <div key={step.key} style={{ border: '1px solid #1e1e35', borderRadius: 9, overflow: 'hidden' }}>
                  <div onClick={() => stepLogs.length > 0 && setExpanded(p => ({ ...p, [step.key]: !p[step.key] }))}
                    style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px', background: '#08081a', cursor: stepLogs.length ? 'pointer' : 'default' }}>
                    <div style={{ width: 22, height: 22, borderRadius: '50%', background: iconBg, border: `1px solid ${iconBorder}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 10, fontWeight: 700, color: iconColor, flexShrink: 0 }}>
                      {state === 'done' ? '✓' : state === 'running' ? '…' : state === 'failed' ? '✕' : idx + 1}
                    </div>
                    <span style={{ fontSize: 12, fontWeight: 600, color: '#ffffff', flex: 1 }}>{step.name}</span>
                    <span style={{ fontSize: 11, color: '#4a4a6a' }}>{state === 'pending' ? 'pending' : state === 'running' ? 'running' : ''}</span>
                    {stepLogs.length > 0 && <span style={{ fontSize: 12, color: '#2e2e52', transform: isExp ? 'rotate(90deg)' : 'none', display: 'inline-block' }}>›</span>}
                  </div>
                  {isExp && (
                    <div style={{ background: '#05050f', borderTop: '1px solid #1e1e35', padding: '10px 14px', fontFamily: 'monospace', fontSize: 11, lineHeight: 1.8, maxHeight: 150, overflowY: 'auto' }}>
                      {stepLogs.map((l, i) => (
                        <div key={i} style={{ display: 'flex', gap: 10 }}>
                          <span style={{ color: '#2e2e52', flexShrink: 0 }}>{new Date(l.timestamp).toLocaleTimeString()}</span>
                          <span style={{ color: l.level === 'success' ? '#2dd4bf' : l.level === 'error' ? '#f43f5e' : l.level === 'warn' ? '#f59e0b' : '#8888aa' }}>{l.message}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </React.Fragment>
        ))}
      </div>

      {status?.status === 'completed' && status.result_url && (
        <div style={{ padding: '12px 20px', borderTop: '1px solid #1e1e35' }}>
          <a href={status.result_url} target="_blank" rel="noreferrer" style={{ color: '#2dd4bf', fontSize: 13, fontWeight: 600, textDecoration: 'none' }}>View Microsite →</a>
        </div>
      )}
    </div>
  );
}
