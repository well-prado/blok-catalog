# ai-agent

An AI agent that remembers the conversation and uses tools. A signed-in user writes; the model answers, or asks for
tools, gets their answers and goes on. Each turn is a durable job, so a crash or a busy provider loses nothing.

| Workflow | What it does |
|---|---|
| `POST /agent/conversations/:id/messages` `{text}` | Keeps the message and queues the turn, in one transaction; `202`. The client picks the id. `409` while the agent is still answering, or when the id is another user's |
| `GET /agent/conversations/:id?after=<seq>` | `{status, error, messages}`: `thinking`, `idle` or `failed`; the messages are what both said, without the tool calls. `404` when it is not theirs |
| queue `agent-turns` | One turn: the last 10 things the person said and all that followed go to the model with the tools; its calls run, and the next turn is queued |
| `agent/save-note`, `agent/list-notes` | The two example tools, on the table `agent_notes` |

```bash
blokctl add recipe ai-agent              # also adds the openai connector
blokctl connection add openai --name openai --field apiKey=<sk-...>
BLOK_PUBLIC_AGENT_MODEL=<a model that takes tools> blokctl dev --workers
```

## A tool of yours

1. Write a workflow like `agent/save-note`: it gets `{owner, call: {id, name, input}}` and answers `{message}`, the text
   of a `{role: "tool", toolCallId, content}` message.
2. In `agent/turn`, describe it in the `tools` of the step `reply`, and copy a pair of steps (`saveNoteCalls`,
   `saveNote`) and a `kept...` step for it. Add its name to the list in `otherCalls`.

`owner` comes from who signed in, never from the model: read and write by it, so a text that talks the model into
something reaches only that person's data. A tool that spends money or writes to somebody should ask the person first.

## What it does when things go wrong

- "Too many calls" or an outage of the model: the turn waits and tries again.
- A refusal for good (a wrong key, no credit): the conversation is `failed`, with the code in `error`, and the person may
  write again.
- A model that calls tools without end is stopped after 8 turns (`too_many_turns`).
- A call to a tool that does not exist gets an error the model reads.
- A conversation left in `thinking` for ten minutes may be taken again by a new message.

## Another model

Every chat node of the catalog takes the same `messages` and `tools` (`anthropic/message@2`, `gemini/generate@1`,
`groq/chat@1`, `mistral/chat@1`, `openrouter/chat@1`, `ollama/chat@1`, ...): add its connector and change the node, the
connection and the model of the step `reply`. Keep `${reply.message}` as it is: some models want their own words back.

To answer in WhatsApp, Telegram or Slack, start the turn from that connector's webhook and add its send node after
`keptReply`.

Tested by `tests/ai-agent.test.ts` against the OpenAI fake: memory, several calls at once, another user's conversation,
too many calls, a refusal and a model that never stops.
