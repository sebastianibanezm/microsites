import React, { useEffect, useState } from 'react';
import NewRequestForm from './components/NewRequestForm';
import JobsList from './components/JobsList';
import JobDrawer from './components/JobDrawer';
import LogPanel from './components/LogPanel';

const LS_KEY = 'msp_job_ids';
const LS_NAMES_KEY = 'msp_account_names';
const MAX_STORED = 50;

function loadJobIds(): string[] {
  try { return JSON.parse(localStorage.getItem(LS_KEY) ?? '[]'); } catch { return []; }
}
function loadAccountNames(): Record<string, string> {
  try { return JSON.parse(localStorage.getItem(LS_NAMES_KEY) ?? '{}'); } catch { return {}; }
}

export default function App() {
  const [jobIds, setJobIds] = useState<string[]>(loadJobIds);
  const [accountNames, setAccountNames] = useState<Record<string, string>>(loadAccountNames);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [logPanelOpen, setLogPanelOpen] = useState(false);

  useEffect(() => { setLogPanelOpen(false); }, [selectedJobId]);

  function handleDrawerClose() {
    setSelectedJobId(null);
    setLogPanelOpen(false);
  }

  function handleJobCreated(jobId: string, accountName: string) {
    setJobIds(prev => {
      const next = [jobId, ...prev].slice(0, MAX_STORED);
      try { localStorage.setItem(LS_KEY, JSON.stringify(next)); } catch { /* ignore quota */ }
      return next;
    });
    setAccountNames(prev => {
      const next = { ...prev, [jobId]: accountName };
      try { localStorage.setItem(LS_NAMES_KEY, JSON.stringify(next)); } catch { /* ignore quota */ }
      return next;
    });
    setSelectedJobId(jobId);
  }

  return (
    <div style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif', background: '#0d1117', color: '#f0f0f8', minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '0 24px', height: 52, borderBottom: '1px solid #1e1e35', background: '#0d0d1f', flexShrink: 0 }}>
        <div style={{ width: 26, height: 26, background: 'linear-gradient(135deg,#7c3aed,#2dd4bf)', borderRadius: 7, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 13, fontWeight: 800, color: '#fff' }}>M</div>
        <span style={{ fontSize: 14, fontWeight: 600, color: '#ffffff' }}>Microsite Pipeline</span>
        <span style={{ fontSize: 12, color: '#4a4a6a' }}>/ Dashboard</span>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 28, marginRight: selectedJobId ? (logPanelOpen ? 800 : 420) : 0, transition: 'margin-right 0.3s ease' }}>
        <div>
          <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase', color: '#4a4a6a', marginBottom: 12 }}>New Request</div>
          <NewRequestForm onJobCreated={handleJobCreated} />
        </div>
        {jobIds.length > 0 && (
          <div>
            <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '.1em', textTransform: 'uppercase', color: '#4a4a6a', marginBottom: 12 }}>Jobs</div>
            <JobsList
              jobIds={jobIds}
              accountNames={accountNames}
              selectedJobId={selectedJobId}
              onSelect={id => setSelectedJobId(prev => prev === id ? null : id)}
            />
          </div>
        )}
      </div>

      <JobDrawer
        jobId={selectedJobId}
        onClose={handleDrawerClose}
        onToggleLogs={() => setLogPanelOpen(p => !p)}
        logsOpen={logPanelOpen}
      />
      {selectedJobId && logPanelOpen && (
        <LogPanel jobId={selectedJobId} onClose={() => setLogPanelOpen(false)} />
      )}
    </div>
  );
}
