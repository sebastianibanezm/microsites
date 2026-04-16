"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.createThread = createThread;
exports.addMessage = addMessage;
exports.createRun = createRun;
exports.pollRun = pollRun;
exports.getLatestAssistantMessage = getLatestAssistantMessage;
exports.listAllAssistants = listAllAssistants;
const openai_1 = __importDefault(require("openai"));
const TERMINAL_STATUSES = new Set(['completed', 'failed', 'cancelled', 'expired', 'requires_action']);
function makeClient(apiKey) {
    return new openai_1.default({ apiKey });
}
async function createThread(apiKey) {
    const client = makeClient(apiKey);
    const thread = await client.beta.threads.create();
    return thread.id;
}
async function addMessage(apiKey, threadId, message) {
    const client = makeClient(apiKey);
    await client.beta.threads.messages.create(threadId, { role: 'user', content: message });
}
async function createRun(apiKey, threadId, assistantId) {
    const client = makeClient(apiKey);
    const run = await client.beta.threads.runs.create(threadId, { assistant_id: assistantId });
    return run.id;
}
async function pollRun(apiKey, threadId, runId, opts = { intervalMs: 1000, timeoutMs: 120000 }) {
    const client = makeClient(apiKey);
    const deadline = Date.now() + opts.timeoutMs;
    while (Date.now() < deadline) {
        const run = await client.beta.threads.runs.retrieve(threadId, runId);
        if (TERMINAL_STATUSES.has(run.status)) {
            return run.status;
        }
        await new Promise((r) => setTimeout(r, opts.intervalMs));
    }
    throw new Error(`pollRun timed out after ${opts.timeoutMs}ms`);
}
async function getLatestAssistantMessage(apiKey, threadId) {
    const client = makeClient(apiKey);
    const messages = await client.beta.threads.messages.list(threadId, {
        limit: 100,
    });
    // Find latest assistant message (list comes in descending order by default)
    const msg = messages.data.find((m) => m.role === 'assistant');
    if (!msg)
        throw new Error('No assistant message found in thread');
    const block = msg.content.find((c) => c.type === 'text');
    if (!block || block.type !== 'text')
        throw new Error('No text content in assistant message');
    return block.text.value;
}
async function listAllAssistants(apiKey) {
    const client = makeClient(apiKey);
    const results = [];
    let after;
    while (true) {
        const page = await client.beta.assistants.list({ limit: 100, after });
        for (const asst of page.data) {
            if (asst.name) {
                results.push({ id: asst.id, name: asst.name, model: asst.model });
            }
        }
        if (!page.has_more)
            break;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        after = page.last_id ?? undefined;
    }
    return results.sort((a, b) => a.name.localeCompare(b.name));
}
//# sourceMappingURL=openai.js.map