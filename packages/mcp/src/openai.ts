import OpenAI from 'openai';

export type RunStatus = 'completed' | 'failed' | 'cancelled' | 'expired' | 'requires_action';

const TERMINAL_STATUSES = new Set<string>(['completed', 'failed', 'cancelled', 'expired', 'requires_action']);

function makeClient(apiKey: string): InstanceType<typeof OpenAI> {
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
    limit: 100,
  });

  // Find latest assistant message (list comes in descending order by default)
  const msg = messages.data.find((m) => m.role === 'assistant');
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
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    after = (page as any).last_id ?? undefined;
  }

  return results.sort((a, b) => a.name.localeCompare(b.name));
}
