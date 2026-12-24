# retell

Calls made by Retell AI's voice agents, by phone or in the browser: start one, read what was said, and check the webhook.

| Node | What it does | Effects |
|---|---|---|
| `retell/start-call@1` | Has an agent call a phone. A repeated step calls once. `{from, to, agentId?, variables?, metadata?}` → `{status, callId}` | `phone.call` |
| `retell/create-web-call@1` | Opens a call for a browser, and answers the token its SDK joins with. `{agentId, variables?, metadata?}` → `{callId, accessToken, expiresAt}` | `phone.call` |
| `retell/get-call@1` | Reads a call: its state and, once it ended, what was said and what came of it. `{callId}` → `{callId, agentId, kind, state, ended, direction, from, to, startedAt, durationMs, endedReason, transcript, recordingUrl, summary, sentiment, successful, voicemail, extracted, metadata}` | none |
| `retell/list-calls@1` | Lists calls, the newest first. `{agentId?, states?, startedAfter?, limit?, cursor?}` → `{calls, nextCursor}` | none |
| `retell/stop-call@1` | Hangs up a call that is under way. `{callId}` → `{status}` | `phone.call` |
| `retell/list-agents@1` | Lists the voice and chat agents. `{limit?, cursor?}` → `{agents, nextCursor}` | none |
| `retell/verify-webhook@1` | Checks Retell's signature over the raw body and answers the call it is about. `{signature, body}` → `{type, call}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Retell AI's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`retell`, provider `retell`:

- `apiKey`: An API key (secret).
- `webhookSecret`: The API key marked in Retell to sign webhooks, for verify-webhook (secret).
- `apiBase`: Optional. Default https://api.retellai.com; the tests point it at the fake.

```bash
blokctl connection add retell --name retell --field apiKey=<apiKey>
```

Retell keeps the key that makes `start-call` call once for one hour; BLOK's retries end long before that. The browser's call begins with
`create-web-call`, whose token goes to Retell's web SDK within the time it answers.

## Steps

```json
{ "name": "startCall", "node": "retell/start-call@1", "inputs": { "from": "+15551230000", "to": "+5511999999999", "variables": { "nome": "Ana" }, "metadata": { "order": "1" } }, "connect": { "retell": "retell" } }
```

```json
{ "name": "createWebCall", "node": "retell/create-web-call@1", "inputs": { "agentId": "ag1" }, "connect": { "retell": "retell" } }
```

```json
{ "name": "getCall", "node": "retell/get-call@1", "inputs": { "callId": "c1" }, "connect": { "retell": "retell" } }
```

```json
{ "name": "listCalls", "node": "retell/list-calls@1", "inputs": { "agentId": "ag1", "states": [ "ended" ], "startedAfter": "2026-01-01T00:00:00Z", "limit": 5 }, "connect": { "retell": "retell" } }
```

```json
{ "name": "stopCall", "node": "retell/stop-call@1", "inputs": { "callId": "c1" }, "connect": { "retell": "retell" } }
```

```json
{ "name": "listAgents", "node": "retell/list-agents@1", "inputs": { "limit": 5 }, "connect": { "retell": "retell" } }
```

```json
{ "name": "verifyWebhook", "node": "retell/verify-webhook@1", "inputs": { "signature": "${request.headers.x-retell-signature}", "body": "${request.rawBody}" }, "connect": { "retell": "retell" } }
```

## Use it

`examples/retell-start-call.json` is ejected as `workflows/v1/retell-start-call/retell-start-call.json`: `POST /retell/start-call` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.retellai.com/api-references) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
