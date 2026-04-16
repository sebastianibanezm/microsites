"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const index_js_1 = require("@modelcontextprotocol/sdk/server/index.js");
const stdio_js_1 = require("@modelcontextprotocol/sdk/server/stdio.js");
const types_js_1 = require("@modelcontextprotocol/sdk/types.js");
const state_1 = require("./state");
const openai_1 = require("./openai");
if (!process.env.OPENAI_API_KEY) {
    console.error('OPENAI_API_KEY environment variable is required');
    process.exit(1);
}
const API_KEY = process.env.OPENAI_API_KEY;
const server = new index_js_1.Server({ name: 'SamsaraGPT', version: '0.1.0' }, { capabilities: { tools: {} } });
server.setRequestHandler(types_js_1.ListToolsRequestSchema, async () => ({
    tools: [
        {
            name: 'ask_samsaragpt',
            description: 'Send a message to a SamsaraGPT assistant and get a response. Stateful by default — reuses the active conversation thread for the assistant. Pass reset=true to start a fresh thread. Does NOT support file uploads or tool calls.',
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
            description: 'List all SamsaraGPT assistants available via the configured API key. Returns id, name, and model for each. Use to discover assistant_id values for ask_samsaragpt.',
            inputSchema: { type: 'object', properties: {}, required: [] },
        },
    ],
}));
server.setRequestHandler(types_js_1.CallToolRequestSchema, async (req) => {
    const { name, arguments: args } = req.params;
    if (name === 'list_assistants') {
        try {
            const assistants = await (0, openai_1.listAllAssistants)(API_KEY);
            return {
                content: [{ type: 'text', text: JSON.stringify(assistants, null, 2) }],
            };
        }
        catch (err) {
            return {
                content: [{ type: 'text', text: JSON.stringify({ error: String(err) }) }],
                isError: true,
            };
        }
    }
    if (name === 'ask_samsaragpt') {
        const assistantId = args?.assistant_id;
        const message = args?.message;
        const reset = args?.reset ?? false;
        try {
            if (reset)
                (0, state_1.setThread)(state_1.DEFAULT_STATE_FILE, assistantId, undefined);
            let threadId = reset ? undefined : (0, state_1.getThread)(state_1.DEFAULT_STATE_FILE, assistantId);
            if (!threadId) {
                threadId = await (0, openai_1.createThread)(API_KEY);
                (0, state_1.setThread)(state_1.DEFAULT_STATE_FILE, assistantId, threadId);
            }
            // Add message — auto-recover if thread expired (404)
            try {
                await (0, openai_1.addMessage)(API_KEY, threadId, message);
            }
            catch (err) {
                const status = err.status;
                if (status === 404) {
                    threadId = await (0, openai_1.createThread)(API_KEY);
                    (0, state_1.setThread)(state_1.DEFAULT_STATE_FILE, assistantId, threadId);
                    await (0, openai_1.addMessage)(API_KEY, threadId, message);
                }
                else {
                    throw err;
                }
            }
            const runId = await (0, openai_1.createRun)(API_KEY, threadId, assistantId);
            const status = await (0, openai_1.pollRun)(API_KEY, threadId, runId);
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
            const response = await (0, openai_1.getLatestAssistantMessage)(API_KEY, threadId);
            return {
                content: [
                    {
                        type: 'text',
                        text: JSON.stringify({ response, thread_id: threadId, error: null }),
                    },
                ],
            };
        }
        catch (err) {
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
    const transport = new stdio_js_1.StdioServerTransport();
    await server.connect(transport);
    console.error('SamsaraGPT MCP server running on stdio');
}
main().catch((err) => {
    console.error('Fatal error:', err);
    process.exit(1);
});
//# sourceMappingURL=index.js.map