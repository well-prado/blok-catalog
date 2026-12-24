# messagebird

Send SMS with MessageBird (now Bird) and see whether they arrived.

| Node | What it does | Effects |
|---|---|---|
| `messagebird/send-sms@1` | Sends an SMS. `{to, from, text, reference?, statusUrl?, sendAt?}` → `{status, id?}` | `messagebird.sms` |
| `messagebird/get-message@1` | Reads whether a message arrived. `{id}` → `{id, reference, recipients}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in MessageBird's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`messagebird`, provider `messagebird`:

- `accessKey`: A live access key (secret).
- `apiBase`: Optional. Default https://rest.messagebird.com; the tests point it at the fake.

```bash
blokctl connection add messagebird --name messagebird --field accessKey=<accessKey>
```

## Writing twice

MessageBird takes no idempotency key. So `send-sms` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "sendSms", "node": "messagebird/send-sms@1", "inputs": { "to": "+5511999990000", "from": "Acme", "text": "Olá" }, "connect": { "messagebird": "messagebird" } }
```

```json
{ "name": "getMessage", "node": "messagebird/get-message@1", "inputs": { "id": "e8077d80" }, "connect": { "messagebird": "messagebird" } }
```

## Use it

`examples/messagebird-send-sms.json` is ejected as `workflows/v1/messagebird-send-sms/messagebird-send-sms.json`: `POST /messagebird/send-sms` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.messagebird.com/api/sms-messaging/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
