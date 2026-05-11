export type LogLevel = 'info' | 'success' | 'warn' | 'error';

export interface LogEntry {
  step: string;
  timestamp: string;
  message: string;
  level: LogLevel;
}

export type StepLogger = (level: LogLevel, message: string) => void;

const MAX_ENTRIES = 2000;
const store = new Map<string, LogEntry[]>();

export function appendLog(jobId: string, entry: LogEntry): void {
  const entries = store.get(jobId) ?? [];
  entries.push(entry);
  if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
  store.set(jobId, entries);
}

export function getLogs(jobId: string): LogEntry[] {
  return [...(store.get(jobId) ?? [])];
}

export function clearLogs(): void {
  store.clear();
}
