# vapi

Phone calls made by Vapi's voice assistants: start or schedule one, read what was said, and answer the tools it calls.

| Node | What it does | Effects |
|---|---|---|
| `vapi/start-call@1` | Has an assistant call a phone, now or later. `{assistantId, phoneNumberId, to, customerName?, variables?, scheduledAt?, name?}` → `{status, callId?}` | `phone.call` |
| `vapi/get-call@1` | Reads a call: its state and, once it ended, what was said and what came of it. `{callId}` → `{callId, state, ended, endedReason, customerNumber, startedAt, endedAt, costUsd, summary, success, transcript, recordingUrl, structuredData}` | none |
| `vapi/list-calls@1` | Lists calls, the newest first. `{assistantId?, phoneNumberId?, createdAfter?, createdBefore?, limit?}` → `{calls}` | none |
| `vapi/list-assistants@1` | Lists the assistants. `{limit?}` → `{assistants}` | none |
| `vapi/verify-webhook@1` | Checks that an event comes from your Vapi server credential and answers it: a call's end, a new state, or the tools the assistant calls. `{secret, body}` → `{type, call, toolCalls, message}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Vapi's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`vapi`, provider `vapi`:

- `apiKey`: A private API key (secret).
- `webhookSecret`: The text of the server's X-Vapi-Secret credential, for verify-webhook.
- `apiBase`: Optional. Default https://api.vapi.ai; the tests point it at the fake.

```bash
blokctl connection add vapi --name vapi --field apiKey=<apiKey>
```

For the webhook create, in Vapi, a Bearer Token credential with the header `X-Vapi-Secret` and no Bearer prefix, and choose it on the
assistant's server. A `tool-calls` event waits for the route's answer: `{ "results": [{ "toolCallId": "...", "result": "..." }] }`, with HTTP 200.

## Writing twice

Vapi takes no idempotency key. So `start-call` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_started"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "startCall", "node": "vapi/start-call@1", "inputs": { "assistantId": "a1", "phoneNumberId": "p1", "to": "+5511999999999", "variables": { "nome": "Ana" }, "scheduledAt": "2026-02-01T13:00:00Z" }, "connect": { "vapi": "vapi" } }
```

```json
{ "name": "getCall", "node": "vapi/get-call@1", "inputs": { "callId": "c1" }, "connect": { "vapi": "vapi" } }
```

```json
{ "name": "listCalls", "node": "vapi/list-calls@1", "inputs": { "assistantId": "a1", "createdAfter": "2026-01-01T00:00:00Z", "limit": 5 }, "connect": { "vapi": "vapi" } }
```

```json
{ "name": "listAssistants", "node": "vapi/list-assistants@1", "inputs": { "limit": 5 }, "connect": { "vapi": "vapi" } }
```

```json
{ "name": "verifyWebhook", "node": "vapi/verify-webhook@1", "inputs": { "secret": "${request.headers.x-vapi-secret}", "body": "${request.rawBody}" }, "connect": { "vapi": "vapi" } }
```

## Use it

`examples/vapi-start-call.json` is ejected as `workflows/v1/vapi-start-call/vapi-start-call.json`: `POST /vapi/start-call` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.vapi.ai/api-reference) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
