import React, { useEffect, useRef, useState } from 'react';
import { getStatus, JobStatus } from '../api';

interface Props {
  jobIds: string[];
  accountNames: Record<string, string>;
  selectedJobId: string | null;
  onSelect: (jobId: string) => void;
}

function isTerminal(s: JobStatus): boolean {
  return s.status === 'completed' || s.status === 'failed';
}

export default function JobsList({ jobIds, accountNames, selectedJobId, onSelect }: Props) {
  const [statuses, setStatuses] = useState<Record<string, JobStatus>>({});
  const terminalRef = useRef<Set<string>>(new Set());
  const missCounters = useRef<Record<string, number>>({});

  useEffect(() => {
    if (jobIds.length === 0) return;

    async function poll() {
      for (const id of jobIds) {
        if (terminalRef.current.has(id)) continue;
        try {
          const s = await getStatus(id);
          missCounters.current[id] = 0;
          if (isTerminal(s)) {
            terminalRef.current.add(id);
          }
          setStatuses(prev => ({ ...prev, [id]: s }));
        } catch {
          missCounters.current[id] = (missCounters.current[id] ?? 0) + 1;
        }
      }
    }

    poll();
    const interval = setInterval(poll, 3000);
    return () => clearInterval(interval);
  }, [jobIds]);

  const visible = jobIds.filter(id => (missCounters.current[id] ?? 0) < 3);
  if (visible.length === 0) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {visible.map(id => {
        const s = statuses[id];
        const isSelected = id === selectedJobId;
        const dotColor = !s
          ? '#2e2e52'
          : s.status === 'running'
          ? '#2dd4bf'
          : s.status === 'completed'
          ? '#22c55e'
          : s.status === 'failed'
          ? '#f43f5e'
          : '#2e2e52';
        const badgeBg =
          s?.status === 'running'
            ? '#0d2525'
            : s?.status === 'completed'
            ? '#0d200d'
            : s?.status === 'failed'
            ? '#200d10'
            : '#1e1e35';
        const badgeColor =
          s?.status === 'running'
            ? '#2dd4bf'
            : s?.status === 'completed'
            ? '#22c55e'
            : s?.status === 'failed'
            ? '#f43f5e'
            : '#8888aa';

        return (
          <div
            key={id}
            onClick={() => onSelect(id)}
            style={{
              background: isSelected ? '#0d1520' : '#0d0d1f',
              border: `1px solid ${isSelected ? '#2dd4bf' : '#1e1e35'}`,
              borderRadius: 10,
              padding: '13px 18px',
              display: 'flex',
              alignItems: 'center',
              gap: 14,
              cursor: 'pointer',
            }}
          >
            <div
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                flexShrink: 0,
                background: dotColor,
                boxShadow: s?.status === 'running' ? '0 0 8px #2dd4bf88' : 'none',
              }}
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#ffffff' }}>
                {accountNames[id] ?? id}
              </div>
              <div style={{ fontSize: 11, color: '#4a4a6a', marginTop: 2 }}>{id}</div>
            </div>
            {s && (
              <span
                style={{
                  borderRadius: 20,
                  padding: '3px 10px',
                  fontSize: 11,
                  fontWeight: 500,
                  background: badgeBg,
                  color: badgeColor,
                }}
              >
                {s.current_step ?? s.status}
              </span>
            )}
            <span style={{ fontSize: 11, color: '#2e2e52', flexShrink: 0 }}>›</span>
          </div>
        );
      })}
    </div>
  );
}
