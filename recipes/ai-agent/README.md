# ai-agent

An AI agent for the signed-in people of an app, on the block `@blok/agent`: it remembers the conversation, uses your
workflows as tools, asks a person before the ones you choose, and stops at the limits you set. A crash repeats no tool
that ended. Needs BLOK 3.0.0-beta.43 or later.

| Workflow | What it does |
|---|---|
| `POST /agent/conversations/:id/messages` `{text}` | Says something to the agent; the client picks the id. `202`: the run sleeps while the agent works. `409` while it is still answering in that conversation, `404` when the id is another user's |
| `GET /agents/conversations/:id?after=<seq>` | The block's: `{status, outcome, reason, waiting, messages}`. It waits for the answer when there is nothing new. `404` when it is not theirs |
| `DELETE /agents/conversations/:id` | The block's: forgets a conversation |
| `agent/answer` | **The agent**: who it is, its model, its tools and its limits. A step for any route or webhook |
| `agent/save-note`, `agent/list-notes` | The two example tools, on the table `agent_notes` |

```bash
blokctl add recipe ai-agent              # also adds the block @blok/agent and the openai connector
blokctl connection add openai --name openai --field apiKey=<sk-...>
BLOK_PUBLIC_AGENT_MODEL=<a model that takes tools> blokctl dev --workers
```

## A tool of yours

1. Write a workflow with no trigger, a `description` and an `input`, like `agent/save-note`. The model reads both.
2. Name it in the `tools` of the step `reply`, in `agent/answer`:

```json
{ "workflow": "workflows/orders/refund@1", "with": { "owner": "${request.body.owner}" }, "use": "ask" }
```

`with` fills what the model must not choose, and the model never sees it. `"use": "ask"` waits for a person, and needs the
block `@blok/approvals` and an `approval` in the same step; the recipes `approvals-slack`, `approvals-telegram` and
`approvals-whatsapp` put the question in a chat. Give `ask` to what spends, deletes or writes to somebody. The tools of an MCP
server come with the recipe `mcp-tools`. The other limits and the guards are in BLOK's guide "An AI agent".

## The same agent elsewhere

`telegram-assistant`, `whatsapp-assistant` and `slack-assistant` bring the webhook and an agent of their own; `chat-widget` puts
one on a website. To have one agent in all of them, change the step `answer` of the recipe's own `answer` workflow to
`workflows/agent/answer@1`, with `conversation`, `owner` and `text`.

## Another model

Before this recipe, `blokctl add block @blok/agent --db anthropic` (or `gemini`, `groq`, `mistral`, `openrouter`, `ollama`, ...)
and that connector.

## Coming from version 1

Version 1 kept the conversations in tables of its own, `agent_conversations` and `agent_messages`. An app that has it goes on
working as it is: nothing changes by itself, and this version does not bring the old conversations over.

Tested by `tests/ai-agent.test.ts` against the OpenAI fake: memory, another user's conversation, too many calls, a refusal and a
model that never stops. Not tried with a real model.
