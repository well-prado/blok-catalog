# mcp-tools

The tools of an MCP server, given to an agent of `@blok/agent`: the model picks one, BLOK runs it.

| Workflow | What it does |
|---|---|
| `mcp-tools/list` | Asks the server which tools it has |
| `mcp-tools/call` | Runs one. A tool that fails tells the model why, and the agent goes on |

```bash
blokctl add recipe mcp-tools             # also adds the mcp connector
blokctl connection add mcp --name mcp --field url=<https://.../mcp> --field token=<its token>
```

It is for an agent the app has: from the recipe `ai-agent`, an assistant recipe, or `blokctl add block @blok/agent`. In the step
that calls `workflows/agents/answer@1`, add to `tools`:

```json
{ "from": "workflows/mcp-tools/list@1", "call": "workflows/mcp-tools/call@1", "use": "ask", "only": ["find_contact"] }
```

- `only` names the tools the agent may see. Without it, a tool the server adds tomorrow is offered too.
- `"use": "ask"` has a person decide each time (`@blok/approvals`, and an `approval` in the same step). Leave it for a server you do
  not control; `"free"` is for tools that only read.
- What a tool answers is read by the model, so a server you do not trust can try to talk it into something.
- When a call was cut off midway, nobody knows if the tool ran: the model gets `"status": "maybe_called"`, and it is not run again.

For a second server, copy the two workflows under another name and bind them to its connection.

Tested by `tests/mcp-tools.test.ts` against the fake MCP server and the fake OpenAI, not with a real one.
