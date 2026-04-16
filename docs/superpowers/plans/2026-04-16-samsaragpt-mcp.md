# SamsaraGPT MCP Server Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local MCP server at `packages/mcp/` that exposes SamsaraGPT OpenAI Assistants to Claude Code via two tools: `ask_samsaragpt` and `list_assistants`.

**Architecture:** Three-file TypeScript package — `state.ts` manages thread persistence, `openai.ts` wraps the OpenAI Assistants API, and `index.ts` wires up the MCP server with tool registration and business logic. State is stored in `~/.samsaragpt-mcp/state.json` so threads survive restarts.

**Tech Stack:** Node.js, TypeScript, `@modelcontextprotocol/sdk`, `openai` npm package, Jest + ts-jest.

**Spec:** `docs/superpowers/specs/2026-04-16-samsaragpt-mcp-design.md`

---

## File Map

| File | Status | Responsibility |
|---|---|---|
| `packages/mcp/package.json` | Create | Package manifest, dependencies |
| `packages/mcp/tsconfig.json` | Create | TypeScript config |
| `packages/mcp/jest.config.js` | Create | Jest config with ts-jest |
| `packages/mcp/src/state.ts` | Create | Read/write `~/.samsaragpt-mcp/state.json` atomically |
| `packages/mcp/src/openai.ts` | Create | OpenAI Assistants API calls (thread, run, poll, fetch, list) |
| `packages/mcp/src/index.ts` | Create | MCP server entry point, tool registration, orchestration |
| `packages/mcp/tests/state.test.ts` | Create | Unit tests for state.ts |
| `packages/mcp/tests/openai.test.ts` | Create | Unit tests for openai.ts with mocked OpenAI client |
| `package.json` (root) | Modify | Add `packages/mcp` to workspaces |
| `.claude/settings.json` | Modify | Register MCP server |

---

## Task 1: Scaffold the package

**Files:**
- Create: `packages/mcp/package.json`
- Create: `packages/mcp/tsconfig.json`
- Create: `packages/mcp/jest.config.js`
- Modify: `package.json` (root)

- [ ] **Step 1: Create `packages/mcp/package.json`**

```json
{
  "name": "@samsara-microsite/mcp",
  "version": "0.1.0",
  "private": true,
  "main": "dist/index.js",
  "scripts": {
    "build": "tsc",
    "test": "jest",
    "start": "node dist/index.js"
  },
  "dependencies": {
    "@modelcontextprotocol/sdk": "^1.10.2",
    "openai": "^4.96.0"
  },
  "devDependencies": {
    "@types/jest": "^29.5.14",
    "@types/node": "^22.0.0",
    "jest": "^29.7.0",
    "ts-jest": "^29.4.9",
    "typescript": "^5.4.0"
  }
}
```

- [ ] **Step 2: Create `packages/mcp/tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2020",
    "module": "commonjs",
    "lib": ["ES2020"],
    "declaration": true,
    "sourceMap": true,
    "outDir": "./dist",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules", "dist", "tests"]
}
```

- [ ] **Step 3: Create `packages/mcp/jest.config.js`**

```js
/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['**/tests/**/*.test.ts'],
  globals: {
    'ts-jest': {
      tsconfig: '<rootDir>/tsconfig.json',
    },
  },
};
```

- [ ] **Step 4: Add `packages/mcp` to root `package.json` workspaces**

Open `package.json` at repo root. In the `"workspaces"` array, add `"packages/mcp"` as the first entry.

- [ ] **Step 5: Install dependencies**

Run from repo root:
```bash
npm install
```

Expected: resolves without errors, `packages/mcp/node_modules` populated.

- [ ] **Step 6: Commit scaffold**

```bash
git add packages/mcp/package.json packages/mcp/tsconfig.json packages/mcp/jest.config.js package.json package-lock.json
git commit -m "chore: scaffold @samsara-microsite/mcp package"
```

---

## Task 2: Implement `state.ts`

**Files:**
- Create: `packages/mcp/src/state.ts`
- Create: `packages/mcp/tests/state.test.ts`

State file path: `~/.samsaragpt-mcp/state.json`
State shape: `Record<string, string>` — keys are `assistant_id`, values are `thread_id`.

- [ ] **Step 1: Write the failing tests**

Create `packages/mcp/tests/state.test.ts`:

```typescript
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { readState, writeState, getThread, setThread } from '../src/state';

const TEST_STATE_DIR = path.join(os.tmpdir(), '.samsaragpt-mcp-test-' + process.pid);
const TEST_STATE_FILE = path.join(TEST_STATE_DIR, 'state.json');

beforeEach(() => {
  fs.rmSync(TEST_STATE_DIR, { recursive: true, force: true });
});

afterAll(() => {
  fs.rmSync(TEST_STATE_DIR, { recursive: true, force: true });
});

describe('readState', () => {
  it('returns empty object when file does not exist', () => {
    expect(readState(TEST_STATE_FILE)).toEqual({});
  });

  it('returns empty object when file is malformed JSON', () => {
    fs.mkdirSync(TEST_STATE_DIR, { recursive: true });
    fs.writeFileSync(TEST_STATE_FILE, 'not-json');
    expect(readState(TEST_STATE_FILE)).toEqual({});
  });

  it('returns parsed state when file is valid', () => {
    fs.mkdirSync(TEST_STATE_DIR, { recursive: true });
    const data = { asst_123: 'thread_abc' };
    fs.writeFileSync(TEST_STATE_FILE, JSON.stringify(data));
    expect(readState(TEST_STATE_FILE)).toEqual(data);
  });
});

describe('writeState', () => {
  it('writes state atomically (file exists after write)', () => {
    const data = { asst_abc: 'thread_xyz' };
    writeState(TEST_STATE_FILE, data);
    const content = fs.readFileSync(TEST_STATE_FILE, 'utf-8');
    expect(JSON.parse(content)).toEqual(data);
  });

  it('creates parent directory if it does not exist', () => {
    const deepPath = path.join(TEST_STATE_DIR, 'subdir', 'state.json');
    writeState(deepPath, { asst_1: 'thread_1' });
    expect(fs.existsSync(deepPath)).toBe(true);
  });
});

describe('getThread / setThread', () => {
  it('returns undefined for unknown assistant', () => {
    expect(getThread(TEST_STATE_FILE, 'asst_unknown')).toBeUndefined();
  });

  it('round-trips thread_id through set then get', () => {
    setThread(TEST_STATE_FILE, 'asst_123', 'thread_abc');
    expect(getThread(TEST_STATE_FILE, 'asst_123')).toBe('thread_abc');
  });

  it('overwrites existing thread_id for same assistant', () => {
    setThread(TEST_STATE_FILE, 'asst_123', 'thread_old');
    setThread(TEST_STATE_FILE, 'asst_123', 'thread_new');
    expect(getThread(TEST_STATE_FILE, 'asst_123')).toBe('thread_new');
  });

  it('removes assistant entry when thread_id is undefined', () => {
    setThread(TEST_STATE_FILE, 'asst_123', 'thread_abc');
    setThread(TEST_STATE_FILE, 'asst_123', undefined);
    expect(getThread(TEST_STATE_FILE, 'asst_123')).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
cd packages/mcp && npx jest tests/state.test.ts --no-coverage
```

Expected: FAIL — `Cannot find module '../src/state'`

- [ ] **Step 3: Implement `packages/mcp/src/state.ts`**

```typescript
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
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
cd packages/mcp && npx jest tests/state.test.ts --no-coverage
```

Expected: PASS — all 8 tests green.

- [ ] **Step 5: Commit**

```bash
git add packages/mcp/src/state.ts packages/mcp/tests/state.test.ts
git commit -m "feat(mcp): add state persistence module"
```

---

## Task 3: Implement `openai.ts`

**Files:**
- Create: `packages/mcp/src/openai.ts`
- Create: `packages/mcp/tests/openai.test.ts`

This module exports pure functions that call the OpenAI Assistants API. All functions throw on unexpected errors; callers handle them.

- [ ] **Step 1: Write the failing tests**

Create `packages/mcp/tests/openai.test.ts`:

```typescript
import { createThread, addMessage, createRun, pollRun, getLatestAssistantMessage, listAllAssistants } from '../src/openai';

const mockCreate = jest.fn();
const mockRetrieve = jest.fn();
const mockList = jest.fn();
const mockRunsCreate = jest.fn();
const mockRunsRetrieve = jest.fn();
const mockMessagesCreate = jest.fn();
const mockMessagesList = jest.fn();

jest.mock('openai', () => {
  return {
    default: jest.fn().mockImplementation(() => ({
      beta: {
        threads: {
          create: mockCreate,
          runs: {
            create: mockRunsCreate,
            retrieve: mockRunsRetrieve,
          },
          messages: {
            create: mockMessagesCreate,
            list: mockMessagesList,
          },
        },
        assistants: {
          list: mockList,
        },
      },
    })),
  };
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('createThread', () => {
  it('returns thread id', async () => {
    mockCreate.mockResolvedValue({ id: 'thread_abc' });
    const id = await createThread('sk-test');
    expect(id).toBe('thread_abc');
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });
});

describe('addMessage', () => {
  it('calls messages.create with correct args', async () => {
    mockMessagesCreate.mockResolvedValue({});
    await addMessage('sk-test', 'thread_abc', 'Hello');
    expect(mockMessagesCreate).toHaveBeenCalledWith('thread_abc', {
      role: 'user',
      content: 'Hello',
    });
  });
});

describe('createRun', () => {
  it('returns run id', async () => {
    mockRunsCreate.mockResolvedValue({ id: 'run_xyz' });
    const id = await createRun('sk-test', 'thread_abc', 'asst_123');
    expect(id).toBe('run_xyz');
    expect(mockRunsCreate).toHaveBeenCalledWith('thread_abc', { assistant_id: 'asst_123' });
  });
});

describe('pollRun', () => {
  it('returns completed status after polling', async () => {
    mockRunsRetrieve
      .mockResolvedValueOnce({ status: 'in_progress' })
      .mockResolvedValueOnce({ status: 'completed' });

    const status = await pollRun('sk-test', 'thread_abc', 'run_xyz', { intervalMs: 0, timeoutMs: 5000 });
    expect(status).toBe('completed');
    expect(mockRunsRetrieve).toHaveBeenCalledTimes(2);
  });

  it('returns failed status immediately', async () => {
    mockRunsRetrieve.mockResolvedValue({ status: 'failed' });
    const status = await pollRun('sk-test', 'thread_abc', 'run_xyz', { intervalMs: 0, timeoutMs: 5000 });
    expect(status).toBe('failed');
  });

  it('throws on timeout', async () => {
    mockRunsRetrieve.mockResolvedValue({ status: 'in_progress' });
    await expect(
      pollRun('sk-test', 'thread_abc', 'run_xyz', { intervalMs: 0, timeoutMs: 10 })
    ).rejects.toThrow('timed out');
  });
});

describe('getLatestAssistantMessage', () => {
  it('returns text from first assistant message', async () => {
    mockMessagesList.mockResolvedValue({
      data: [
        {
          role: 'assistant',
          content: [{ type: 'text', text: { value: 'Hello there!' } }],
        },
      ],
    });
    const text = await getLatestAssistantMessage('sk-test', 'thread_abc');
    expect(text).toBe('Hello there!');
  });

  it('throws if no assistant message found', async () => {
    mockMessagesList.mockResolvedValue({ data: [] });
    await expect(getLatestAssistantMessage('sk-test', 'thread_abc')).rejects.toThrow('No assistant message');
  });
});

describe('listAllAssistants', () => {
  it('paginates and returns named assistants sorted by name', async () => {
    mockList
      .mockResolvedValueOnce({
        data: [
          { id: 'asst_1', name: 'Zebra', model: 'gpt-4o' },
          { id: 'asst_2', name: '', model: 'gpt-4o' },
        ],
        has_more: true,
        last_id: 'asst_2',
      })
      .mockResolvedValueOnce({
        data: [{ id: 'asst_3', name: 'Apple', model: 'gpt-4o' }],
        has_more: false,
        last_id: 'asst_3',
      });

    const result = await listAllAssistants('sk-test');
    expect(result).toEqual([
      { id: 'asst_3', name: 'Apple', model: 'gpt-4o' },
      { id: 'asst_1', name: 'Zebra', model: 'gpt-4o' },
    ]);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

```bash
cd packages/mcp && npx jest tests/openai.test.ts --no-coverage
```

Expected: FAIL — `Cannot find module '../src/openai'`

- [ ] **Step 3: Implement `packages/mcp/src/openai.ts`**

```typescript
import OpenAI from 'openai';

export type RunStatus = 'completed' | 'failed' | 'cancelled' | 'expired' | 'requires_action';

const TERMINAL_STATUSES = new Set<string>(['completed', 'failed', 'cancelled', 'expired', 'requires_action']);

function makeClient(apiKey: string): OpenAI {
  return new OpenAI({ apiKey });
}

export async function createThread(apiKey: string): Promise<string> {
  const client = makeClient(apiKey);
  const thread = await client.beta.threads.create();
  return thread.id;
}

export async function addMessage(apiKey: string, threadId: string, message: string): Promise<void> {
  const client = makeClient(apiKey);
  await client.beta.threads.messages.create(threadId, { role: 'user', content: message });
}

export async function createRun(apiKey: string, threadId: string, assistantId: string): Promise<string> {
  const client = makeClient(apiKey);
  const run = await client.beta.threads.runs.create(threadId, { assistant_id: assistantId });
  return run.id;
}

export async function pollRun(
  apiKey: string,
  threadId: string,
  runId: string,
  opts: { intervalMs: number; timeoutMs: number } = { intervalMs: 1000, timeoutMs: 120_000 }
): Promise<RunStatus> {
  const client = makeClient(apiKey);
  const deadline = Date.now() + opts.timeoutMs;

  while (Date.now() < deadline) {
    const run = await client.beta.threads.runs.retrieve(threadId, runId);
    if (TERMINAL_STATUSES.has(run.status)) {
      return run.status as RunStatus;
    }
    await new Promise((r) => setTimeout(r, opts.intervalMs));
  }

  throw new Error(`pollRun timed out after ${opts.timeoutMs}ms`);
}

export async function getLatestAssistantMessage(apiKey: string, threadId: string): Promise<string> {
  const client = makeClient(apiKey);
  const messages = await client.beta.threads.messages.list(threadId, {
    order: 'desc',
    limit: 1,
    // @ts-ignore — role filter is valid per API but not typed in SDK yet
    role: 'assistant',
  });

  const msg = messages.data[0];
  if (!msg) throw new Error('No assistant message found in thread');

  const block = msg.content.find((c) => c.type === 'text');
  if (!block || block.type !== 'text') throw new Error('No text content in assistant message');

  return block.text.value;
}

export interface AssistantInfo {
  id: string;
  name: string;
  model: string;
}

export async function listAllAssistants(apiKey: string): Promise<AssistantInfo[]> {
  const client = makeClient(apiKey);
  const results: AssistantInfo[] = [];
  let after: string | undefined;

  while (true) {
    const page = await client.beta.assistants.list({ limit: 100, after });
    for (const asst of page.data) {
      if (asst.name) {
        results.push({ id: asst.id, name: asst.name, model: asst.model });
      }
    }
    if (!page.has_more) break;
    after = page.last_id ?? undefined;
  }

  return results.sort((a, b) => a.name.localeCompare(b.name));
}
```

- [ ] **Step 4: Run tests to verify they pass**

```bash
cd packages/mcp && npx jest tests/openai.test.ts --no-coverage
```

Expected: PASS — all tests green.

- [ ] **Step 5: Commit**

```bash
git add packages/mcp/src/openai.ts packages/mcp/tests/openai.test.ts
git commit -m "feat(mcp): add OpenAI Assistants API client module"
```

---

## Task 4: Implement `index.ts` (MCP server)

**Files:**
- Create: `packages/mcp/src/index.ts`

This is the entry point. It validates env vars, registers the two MCP tools, and handles the business logic (thread reuse, 404 recovery, polling, error shaping).

- [ ] **Step 1: Create `packages/mcp/src/index.ts`**

```typescript
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { getThread, setThread, DEFAULT_STATE_FILE } from './state';
import {
  createThread,
  addMessage,
  createRun,
  pollRun,
  getLatestAssistantMessage,
  listAllAssistants,
} from './openai';

if (!process.env.OPENAI_API_KEY) {
  console.error('OPENAI_API_KEY environment variable is required');
  process.exit(1);
}
const API_KEY = process.env.OPENAI_API_KEY as string;

const server = new Server(
  { name: 'SamsaraGPT', version: '0.1.0' },
  { capabilities: { tools: {} } }
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'ask_samsaragpt',
      description:
        'Send a message to a SamsaraGPT assistant and get a response. Stateful by default — reuses the active conversation thread for the assistant. Pass reset=true to start a fresh thread. Does NOT support file uploads or tool calls.',
      inputSchema: {
        type: 'object',
        properties: {
          assistant_id: {
            type: 'string',
            description: 'OpenAI assistant ID (e.g. asst_O8n1o4kS9jI4yBVaewLBwxgN). Use list_assistants to discover IDs.',
          },
          message: { type: 'string', description: 'The message to send.' },
          reset: {
            type: 'boolean',
            description: 'If true, discard the existing thread and start fresh. Default false.',
          },
        },
        required: ['assistant_id', 'message'],
      },
    },
    {
      name: 'list_assistants',
      description:
        'List all SamsaraGPT assistants available via the configured API key. Returns id, name, and model for each. Use to discover assistant_id values for ask_samsaragpt.',
      inputSchema: { type: 'object', properties: {}, required: [] },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (req) => {
  const { name, arguments: args } = req.params;

  if (name === 'list_assistants') {
    try {
      const assistants = await listAllAssistants(API_KEY);
      return {
        content: [{ type: 'text', text: JSON.stringify(assistants, null, 2) }],
      };
    } catch (err) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ error: String(err) }) }],
        isError: true,
      };
    }
  }

  if (name === 'ask_samsaragpt') {
    const assistantId = args?.assistant_id as string;
    const message = args?.message as string;
    const reset = (args?.reset as boolean | undefined) ?? false;

    try {
      if (reset) setThread(DEFAULT_STATE_FILE, assistantId, undefined);
      let threadId = reset ? undefined : getThread(DEFAULT_STATE_FILE, assistantId);

      if (!threadId) {
        threadId = await createThread(API_KEY);
        setThread(DEFAULT_STATE_FILE, assistantId, threadId);
      }

      // Add message — auto-recover if thread expired (404)
      try {
        await addMessage(API_KEY, threadId, message);
      } catch (err: unknown) {
        const status = (err as { status?: number }).status;
        if (status === 404) {
          threadId = await createThread(API_KEY);
          setThread(DEFAULT_STATE_FILE, assistantId, threadId);
          await addMessage(API_KEY, threadId, message);
        } else {
          throw err;
        }
      }

      const runId = await createRun(API_KEY, threadId, assistantId);
      const status = await pollRun(API_KEY, threadId, runId);

      if (status !== 'completed') {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ response: null, thread_id: null, error: `Run ended with status: ${status}` }),
            },
          ],
          isError: true,
        };
      }

      const response = await getLatestAssistantMessage(API_KEY, threadId);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ response, thread_id: threadId, error: null }),
          },
        ],
      };
    } catch (err) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ response: null, thread_id: null, error: String(err) }),
          },
        ],
        isError: true,
      };
    }
  }

  return {
    content: [{ type: 'text', text: JSON.stringify({ error: `Unknown tool: ${name}` }) }],
    isError: true,
  };
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('SamsaraGPT MCP server running on stdio');
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
```

- [ ] **Step 2: Build the package**

```bash
cd packages/mcp && npm run build
```

Expected: `dist/` directory created with `index.js`, `state.js`, `openai.js`. Zero TypeScript errors.

- [ ] **Step 3: Smoke-test the server starts**

Run from repo root:
```bash
OPENAI_API_KEY=test node packages/mcp/dist/index.js &
sleep 1
kill %1
```

Expected: prints `SamsaraGPT MCP server running on stdio` then exits cleanly.

- [ ] **Step 4: Verify env var guard**

Run from repo root:
```bash
node packages/mcp/dist/index.js; echo "exit code: $?"
```

Expected: prints `OPENAI_API_KEY environment variable is required`, exits with code 1.

- [ ] **Step 5: Commit**

```bash
git add packages/mcp/src/index.ts
git commit -m "feat(mcp): add MCP server entry point with ask_samsaragpt and list_assistants tools"
```

---

## Task 5: Register MCP in Claude Code and verify end-to-end

**Files:**
- Modify: `.claude/settings.json`

- [ ] **Step 1: Get the absolute path to the built entry point**

```bash
echo "$(pwd)/packages/mcp/dist/index.js"
```

Copy the output — you'll need it in the next step.

- [ ] **Step 2: Add the MCP server to `.claude/settings.json`**

Open `.claude/settings.json`. Add or merge into the `"mcpServers"` key:

```json
{
  "mcpServers": {
    "SamsaraGPT": {
      "command": "node",
      "args": ["<absolute-path-from-step-1>"],
      "env": {
        "OPENAI_API_KEY": "<your-key>"
      }
    }
  }
}
```

Replace `<absolute-path-from-step-1>` and `<your-key>` with real values.

- [ ] **Step 3: Reload Claude Code and verify tools appear**

Restart Claude Code (or run `/mcp` if already running). Verify that `SamsaraGPT` appears in the MCP server list with `ask_samsaragpt` and `list_assistants` tools.

- [ ] **Step 4: Run a live end-to-end test**

In Claude Code, ask:

> Use list_assistants to show me the available SamsaraGPT assistants.

Expected: JSON array of assistants with id/name/model.

Then:

> Use ask_samsaragpt with assistant_id `asst_O8n1o4kS9jI4yBVaewLBwxgN` and message "What Samsara products are available for fleet management?"

Expected: a response from the assistant. Check that `~/.samsaragpt-mcp/state.json` was created and contains the thread_id.

- [ ] **Step 5: Commit settings**

```bash
git add .claude/settings.json
git commit -m "chore: register SamsaraGPT MCP server in Claude Code settings"
```

---

## Done

All tasks complete when:
- `npm test --workspace=packages/mcp` passes
- `npm run build --workspace=packages/mcp` produces zero TypeScript errors
- Claude Code lists `SamsaraGPT` as an available MCP server
- `ask_samsaragpt` and `list_assistants` tools are callable and return correct responses
- `~/.samsaragpt-mcp/state.json` persists thread state between calls
