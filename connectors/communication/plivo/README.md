# plivo

Send SMS with Plivo and see whether they arrived.

| Node | What it does | Effects |
|---|---|---|
| `plivo/send-sms@1` | Sends an SMS. `{to, from, text, statusUrl?}` → `{status, id?}` | `plivo.sms` |
| `plivo/get-message@1` | Reads whether a message arrived. `{id}` → `{id, state, errorCode, to, units, price}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Plivo's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`plivo`, provider `plivo`:

- `authId`: The account's Auth ID.
- `authToken`: Its Auth Token (secret).
- `apiBase`: Optional. Default https://api.plivo.com; the tests point it at the fake.

```bash
blokctl connection add plivo --name plivo --field authId=<authId> --field authToken=<authToken>
```

## Writing twice

Plivo takes no idempotency key. So `send-sms` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "sendSms", "node": "plivo/send-sms@1", "inputs": { "to": "+5511999990000", "from": "+14155550100", "text": "Your code is 1234" }, "connect": { "plivo": "plivo" } }
```

```json
{ "name": "getMessage", "node": "plivo/get-message@1", "inputs": { "id": "db3ce55a" }, "connect": { "plivo": "plivo" } }
```

## Use it

`examples/plivo-send-sms.json` is ejected as `workflows/v1/plivo-send-sms/plivo-send-sms.json`: `POST /plivo/send-sms` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://www.plivo.com/docs/messaging/api/message) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.1: `plivo/send-sms@1` answers `upstream_unavailable`, not a crash, when Plivo gives no `message_uuid` (CAT-93).
- 0.1.0: first release.
