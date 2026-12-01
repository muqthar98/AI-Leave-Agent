# AI Leave Agent — Backend

An AI agent that answers employee leave questions and applies leave on
their behalf, using tool-calling and a hard confirmation gate. Works with
**either Claude or an NVIDIA-hosted model**, selected with one environment
variable — the agent logic, tools, and confirmation gate are identical
either way. Two ways to use it, sharing the same core:

- **CLI** (`agent.js`) — a terminal chat with a blocking yes/no prompt.
- **API server** (`server/`) — an Express server for the `ai-leave-agent-frontend` React app.

## Architecture

```
 Employee                 React frontend             Claude / NVIDIA
 (browser) ──chat+confirm──▶  (Vite)                  (tool-calling API)
                                │                              ▲
                                ▼                              │ model call
                 ┌─────────────────────────────────────────────┴───┐
                 │                 Backend (Node.js)                │
                 │  ┌───────────────┐   tool calls   ┌────────────┐ │
                 │  │  Express API  │───────────────▶│ Agent core │ │
                 │  │ (HTTP + the   │                │(providers. │ │
                 │  │ confirmation  │                │ js + tools.│ │
                 │  │     gate)     │                │    js)     │ │
                 │  └───────────────┘                └─────┬──────┘ │
                 └──────────────────────────────────────────┼───────┘
                                                              │
                    ┌───────────────────┐    reads/writes    │
   CLI (agent.js) ──┼─▶ same Agent core  ◀────────────────────┘
   (terminal, no UI)│                   │
                    └───────────────────┘
                              ▲
                              │
                     SQLite database
                   (~/.leave-agent/leave_agent.db)
```

The browser talks to Express, which talks to the agent core; the CLI talks
to the same agent core directly, with no Express/browser involved. Either
way, the agent core is the only thing that calls the model (via
`providers.js`) or touches data (via `tools.js`). See the diagram artifact
in this conversation for a visual version of this.

## Choosing a model provider

Set `MODEL_PROVIDER` before starting the CLI or the server:

| `MODEL_PROVIDER` | Needs | Model env var |
|---|---|---|
| `anthropic` (default) | `ANTHROPIC_API_KEY` | `LEAVE_AGENT_MODEL` (default `claude-sonnet-5-5`) |
| `nvidia` | `NVIDIA_API_KEY` | `NVIDIA_MODEL` (default `meta/llama-3.1-70b-instruct`) |

Get an NVIDIA API key at https://build.nvidia.com/settings — NVIDIA's
hosted models are served through an OpenAI-compatible API
(`https://integrate.api.nvidia.com/v1`), which is why this project also
depends on the `openai` package. `meta/llama-3.1-70b-instruct` is one of
the NVIDIA-hosted models that supports function/tool calling; if you pick
a different `NVIDIA_MODEL`, confirm on its model card in the catalog that
it supports tool calling, or the agent won't be able to call its tools.

Starting with the wrong or missing key for whichever provider you picked
fails immediately with a clear error — it won't silently fall back to the
other provider.

### How this works under the hood

`providers.js` normalizes both APIs into one shape (`textBlocks`,
`toolCalls`, `rawAssistantMessage`) so `agent.js` and
`server/sessionAgent.js` never need to know which provider is active.
Anthropic returns tool calls as `tool_use` content blocks and expects tool
results bundled into one `user` message; NVIDIA's OpenAI-compatible API
returns `tool_calls` on the assistant message and expects one `role:"tool"`
message per result. Both are handled by `runTurn()` / `toolResultMessages()`
in `providers.js` — nothing else in the project changes between providers.

A conversation's message history is kept in whichever provider's native
format was active for that session; don't switch `MODEL_PROVIDER` for a
session already in progress (restart the CLI, or start a new session on
the server, after changing providers).

## The confirmation gate

Before any leave is applied, the agent must call `preview_leave_request`
and show the employee the exact dates, working-day count, and resulting
balance, then wait for an explicit yes.

- **CLI**: enforced twice — the system prompt instructs the model to wait
  for confirmation, and `agent.js` independently blocks on a real
  keyboard yes/no prompt before `applyLeave()` is ever called, regardless
  of what the model believed the user had said.
- **Server/frontend**: `server/sessionAgent.js` pauses the conversation
  the moment `apply_leave` is called and returns a `confirmation_required`
  response instead of executing it. Nothing is applied until the browser's
  own follow-up `POST /api/confirm` arrives for that exact session — the
  UI's Confirm/Not now buttons are the real gate.

## Data storage

Employees, balances, holidays, policy text, and the leave ledger all live
in a SQLite database at `~/.leave-agent/leave_agent.db` — inside your home
directory, not inside this project folder. `db.js` creates and seeds it
automatically the first time anything touches it; there's nothing to run
by hand. Override `LEAVE_AGENT_DB_PATH` if you want the file somewhere
else.

## Setup — CLI

```bash
npm install
export ANTHROPIC_API_KEY=sk-ant-...      # or: export MODEL_PROVIDER=nvidia; export NVIDIA_API_KEY=nvapi-...
npm start
```

## Setup — API server (for the React frontend)

```bash
npm install
export ANTHROPIC_API_KEY=sk-ant-...      # or the NVIDIA pair above
npm run server          # listens on http://localhost:8787
```

Then start `ai-leave-agent-frontend` separately (`npm install && npm run
dev`) — it talks to this server over `/api/*` and needs no changes for
either provider.

### API endpoints

| Method & path | Purpose |
|---|---|
| `GET /api/employees` | List employees for the frontend's picker |
| `GET /api/balance/:employeeId` | Current balance for the sidebar |
| `POST /api/session` | Start a chat session `{ employeeId }` → `{ sessionId }` |
| `POST /api/chat` | `{ sessionId, message }` → `{ type: 'reply', text }` or `{ type: 'confirmation_required', narration, preview, requestedInput }` |
| `POST /api/confirm` | `{ sessionId, confirmed }` → resumes the paused turn and returns the final `reply` |

Sessions are kept in memory on the server (a `Map`) — restart the server
and open sessions are lost. Swap in Redis or similar for anything beyond
local use.

## Files

```
ai-leave-agent-backend/
├── package.json
├── agent.js             # CLI loop, tool-call dispatch, confirmation gate
├── providers.js         # Claude / NVIDIA provider switch (MODEL_PROVIDER)
├── toolSchema.js        # tool definitions (Anthropic-style; converted to
│                         # OpenAI function format for NVIDIA automatically)
├── tools.js             # tool implementations (balance/holiday/policy/apply) — query SQLite
├── db.js                # opens/creates/seeds the SQLite database
└── server/
    ├── index.js         # Express API: sessions, chat, confirm
    └── sessionAgent.js  # HTTP-friendly agent loop with pause/resume at apply_leave
```

The actual data lives outside this folder, in `~/.leave-agent/leave_agent.db` — see "Data storage" above.
