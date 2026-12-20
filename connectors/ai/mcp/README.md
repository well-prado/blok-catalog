# mcp

A Model Context Protocol **client**: a workflow lists a remote MCP server's tools and calls one, over Streamable
HTTP with plain `fetch`. Hand `mcp/list-tools@1`'s `tools` to any `llm/chat@1` node (`anthropic/message@2`,
`azure-openai/chat@1`, `openrouter/chat@1`) and run the call the model picks with `mcp/call-tool@1`.

| Node | What it does | Effects |
|---|---|---|
| `mcp/list-tools@1` | `{timeoutMs?}` → `{tools: [{name, title?, description?, inputSchema, outputSchema?, annotations?}], server: {name, version}, protocolVersion}` | none |
| `mcp/call-tool@1` | `{name, arguments?, repeatable?, timeoutMs?}` → `{status: called \| maybe_called, isError, text, content, structuredContent?}` | `mcp.call` |

## How it talks

Each step opens its own session: `initialize` (protocol `2025-06-18`, the server may agree to another), the
`notifications/initialized` notification, then `tools/list` (every page, following `nextCursor`) or `tools/call`, then
`DELETE` of the session. Every request is one JSON-RPC 2.0 message by `POST` to the connection's `url`, with `Accept:
application/json, text/event-stream`; the answer may be a JSON body or an event stream, where the event carrying the
request's id is the answer (progress notifications before it are skipped). The `Mcp-Session-Id` the server gives, and
`MCP-Protocol-Version`, go back on every later request. Servers that ask the client things mid-call (sampling,
elicitation) are not served: this is a tools client.

## Tool results and errors

- A tool that runs and fails (`isError: true`) is an **answer**: `isError` is true and `content`/`text` say why, so a
  model can read it and try again.
- A JSON-RPC error is an error: `-32602` for an unknown tool (its message says "Unknown tool") and `-32601` method
  not found are `not_found`; other `-32602` (bad arguments), `-32600` and `-32700` are `invalid_input`; any other code
  (the server's own) is `provider_rejected`.
- HTTP: 401 `unauthorized`, 403 `forbidden`, 404 `not_found` (a wrong url), other 4xx `invalid_input`, 429
  `rate_limited`, 5xx `upstream_unavailable`; nothing listening, a dropped connection before the call, or an answer
  without the request's id: `upstream_unavailable`.
- `timeout`: no answer within `timeoutMs` (one budget for the whole exchange, default 60 s). On `tools/call` a lost
  answer (timeout or dropped connection) is also `timeout`: the tool may have run. It is not retried.

## Calling twice

MCP takes no idempotency key, and a tool may do anything (send, pay, delete). So a step that has started before
(`ctx.stepStarts > 1`: a crash or timeout after it began) calls nothing and answers `{status: "maybe_called"}`; the
workflow decides. When the tool is safe to repeat (read-only, idempotent: its `annotations` say `readOnlyHint` or
`idempotentHint`), set `repeatable: true` and a restarted step calls it again.

```json
{
  "name": "tools",
  "node": "mcp/list-tools@1",
  "inputs": {},
  "connect": { "mcp": "mcp" }
}
```

```json
{
  "name": "call",
  "node": "mcp/call-tool@1",
  "inputs": { "name": "${plan.toolCalls.0.name}", "arguments": "${plan.toolCalls.0.input}" },
  "connect": { "mcp": "mcp" }
}
```

## Connection

`mcp`, provider `mcp` (closed: only these two fields):

- `url`: the server's Streamable HTTP endpoint (`https://mcp.example.com/mcp`). It is the whole address, so a test
  points it at the fake (there is no separate `apiBase`).
- `token` (optional): sent as `Authorization: Bearer <token>`; never in an error message. A server that needs OAuth
  takes the access token you obtained for it.

```bash
blokctl connection add mcp --name mcp --field url=https://mcp.example.com/mcp --field token=<token>
```

One connection is one server; bind the step to another name (`"connect": { "mcp": "github-mcp" }`) for another.

## Use it

`examples/mcp-agent-step.json` is ejected as `workflows/v1/mcp-ask/mcp-ask.json`: `POST /ai/mcp/ask` lists the
server's tools, lets Claude pick one with `anthropic/message@2`, and calls it.

## Fake and tests

`fake/server.ts` is an MCP server on `kit/fake-http.ts`: `/mcp` answers JSON with a session, `/sse/mcp` an event
stream (a notification, then the answer), `/stateless/mcp` keeps no session, `/slow/mcp` answers `tools/call` after
1.5 s. It checks the Bearer token, the Accept header, the session id, the protocol version header and that
`notifications/initialized` came first. Tools: `echo`, `add`, `fail` (isError), over two `tools/list` pages.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: `mcp/list-tools@1` and `mcp/call-tool@1` (Streamable HTTP, JSON and event-stream answers, sessions).
