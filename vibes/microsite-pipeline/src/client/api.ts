const API_KEY = import.meta.env.VITE_API_KEY as string;

const headers = () => ({
  'Content-Type': 'application/json',
  'X-Api-Key': API_KEY,
});

export interface RunJobParams {
  account_name: string;
  exec_sponsor: string;
  pdf_base64: string;
  logo_base64: string;
}

export interface JobStatus {
  job_id: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  current_step: string | null;
  result_url: string | null;
  error: string | null;
}

export interface LogEntry {
  step: string;
  timestamp: string;
  message: string;
  level: 'info' | 'success' | 'warn' | 'error';
}

export async function runJob(params: RunJobParams): Promise<{ job_id: string }> {
  const res = await fetch('/api/run', {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify(params),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return res.json();
}

export async function getStatus(jobId: string): Promise<JobStatus> {
  const res = await fetch(`/api/status/${jobId}`, { headers: headers() });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function getLogs(jobId: string): Promise<LogEntry[]> {
  const res = await fetch(`/api/logs/${jobId}`, { headers: headers() });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
