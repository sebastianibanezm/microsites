# SamsaraGPT MCP Server — Design Spec

**Date:** 2026-04-16
**Status:** Approved

---

## Overview

A Model Context Protocol (MCP) server that wraps Samsara's internal OpenAI Assistants (SamsaraGPT) and exposes them to Claude Code as callable tools. One MCP serves all assistants; the specific assistant is selected at call time by the invoking skill.

---

## Architecture

### Package Location

`packages/mcp/` — added to the npm workspace. Standalone: no dependency on CDK or lambda packages.

### Runtime

Node.js process, TypeScript, using `@modelcontextprotocol/sdk` (stdio transport). Runs locally on the developer's machine, registered in `.claude/settings.json` as an MCP server.

### Startup Validation

On startup, if `OPENAI_API_KEY` is not set, the server must exit immediately with a clear error message: `"OPENAI_API_KEY environment variable is required"`. Do not start the server and fail silently on first call.

### State Persistence

Thread state is persisted to `~/.samsaragpt-mcp/state.json` — a JSON object keyed by `assistant_id`, each value being the active `thread_id` for that assistant.

```json
{
  "asst_O8n1o4kS9jI4yBVaewLBwxgN": "thread_abc123",
  "asst_lizFbmJKM3CFkiia8h63MiFg": "thread_xyz789"
}
```

**Startup:** If the file is missing, treat as `{}`. If the file is malformed JSON, log a warning and treat as `{}` — do not throw.

**Writes:** Use atomic write (write to a `.tmp` file, then `fs.renameSync` to final path) to prevent torn writes. Given single-user local scope, this is sufficient without file locking.

**Thread expiry:** OpenAI threads expire after 60 days. If a `POST /threads/{thread_id}/messages` call returns 404, auto-create a new thread, update state, and retry the message transparently.

---

## Tools

### `ask_samsaragpt`

The primary tool. Sends a message to a SamsaraGPT assistant and returns its response.

**Parameters:**

| Name | Type | Required | Description |
|---|---|---|---|
| `assistant_id` | string | yes | OpenAI assistant ID (e.g. `asst_O8n1o4kS9jI4yBVaewLBwxgN`) |
| `message` | string | yes | The user message to send |
| `reset` | boolean | no | If true, discard the existing thread and start fresh. Default: false |

**Return type** (always the same shape):

```ts
{
  response: string | null,  // null on error
  thread_id: string | null, // null on error
  error: string | null      // null on success
}
```

MCP tools must not throw — errors are returned as content with `response: null` and a descriptive `error` string.

**Behavior:**

1. Load state file. If `assistant_id` has an active `thread_id` and `reset` is false, reuse it. Otherwise create a new thread. If `reset` is true, drop the old thread ID from state (do not delete it from OpenAI — abandoned threads expire naturally).
2. Add the message to the thread. If OpenAI returns 404, create a new thread, update state, and retry once.
3. Create a run against the assistant.
4. Poll `GET /threads/{thread_id}/runs/{run_id}` every 1s. Terminal statuses: `completed`, `failed`, `cancelled`, `expired`, `requires_action`. Timeout after 120s. Treat `requires_action` as an error (this server has no tool-dispatch capability). Treat timeout as an error.
5. On `completed`: retrieve the latest assistant message using `GET /threads/{thread_id}/messages?order=desc&limit=1&role=assistant`. Return the first text content block.
6. On any error status: return `{ response: null, thread_id: null, error: "<status or description>" }`.

---

### `list_assistants`

Lists all OpenAI assistants accessible via the configured API key.

**Parameters:** none

**Behavior:** Paginate through all pages of `GET /v1/assistants` (cursor-based, 100 per page) until exhausted. Filter to assistants with a non-empty name. Sort alphabetically by name.

**Returns:** `Array<{ id: string, name: string, model: string }>`

**Use case:** Lets the caller (skill or Claude) discover which `assistant_id` to pass to `ask_samsaragpt`.

---

## Configuration

| Env var | Required | Description |
|---|---|---|
| `OPENAI_API_KEY` | yes | OpenAI service account key with Assistants API access |

Register in `.claude/settings.json`. Use an absolute path to the built entry point to avoid CWD dependency:

```json
{
  "mcpServers": {
    "SamsaraGPT": {
      "command": "node",
      "args": ["/absolute/path/to/packages/mcp/dist/index.js"],
      "env": {
        "OPENAI_API_KEY": "<key>"
      }
    }
  }
}
```

---

## Data Flow

```
Claude Code
    │
    │  ask_samsaragpt(assistant_id, message)
    ▼
MCP Server (packages/mcp)
    │
    ├── read ~/.samsaragpt-mcp/state.json
    │       └── thread_id (existing or new; auto-recover on 404)
    │
    ├── POST /v1/threads/{thread_id}/messages
    ├── POST /v1/threads/{thread_id}/runs  { assistant_id }
    ├── GET  /v1/threads/{thread_id}/runs/{run_id}  [poll every 1s, 120s timeout]
    └── GET  /v1/threads/{thread_id}/messages?order=desc&limit=1&role=assistant
    │
    └── return { response, thread_id, error }
```

---

## File Structure

```
packages/mcp/
├── src/
│   ├── index.ts          # MCP server entry point, tool registration
│   ├── openai.ts         # OpenAI Assistants API client (thread, run, poll, fetch)
│   └── state.ts          # Read/write ~/.samsaragpt-mcp/state.json (atomic)
├── package.json
└── tsconfig.json
```

---

## Out of Scope

- Uploading files or managing vector stores
- Creating or modifying assistants
- Web/HTTP transport (stdio only, local use)
- Multi-user or team deployment
