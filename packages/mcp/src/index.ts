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
    if (typeof args?.assistant_id !== 'string' || typeof args?.message !== 'string') {
      return {
        content: [{ type: 'text', text: JSON.stringify({ response: null, thread_id: null, error: 'Invalid arguments: assistant_id and message must be strings' }) }],
        isError: true,
      };
    }
    const assistantId = args.assistant_id;
    const message = args.message;
    const reset = typeof args.reset === 'boolean' ? args.reset : false;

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
