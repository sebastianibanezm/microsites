import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

export const DEFAULT_STATE_FILE = path.join(os.homedir(), '.samsaragpt-mcp', 'state.json');

type State = Record<string, string>;

export function readState(filePath: string = DEFAULT_STATE_FILE): State {
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as State;
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error('[state] Failed to read state file, starting fresh:', err);
    }
    return {};
  }
}

export function writeState(filePath: string = DEFAULT_STATE_FILE, state: State): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = filePath + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf-8');
  fs.renameSync(tmp, filePath);
}

export function getThread(filePath: string = DEFAULT_STATE_FILE, assistantId: string): string | undefined {
  return readState(filePath)[assistantId];
}

export function setThread(filePath: string = DEFAULT_STATE_FILE, assistantId: string, threadId: string | undefined): void {
  const state = readState(filePath);
  if (threadId === undefined) {
    delete state[assistantId];
  } else {
    state[assistantId] = threadId;
  }
  writeState(filePath, state);
}
