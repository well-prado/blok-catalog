# mocean

Send SMS and check phone numbers with a code through Mocean.

| Node | What it does | Effects |
|---|---|---|
| `mocean/send-sms@1` | Sends an SMS. `{to, text, sender?}` → `{status, id, provider}` | `sms.send` |
| `mocean/get-sms-status@1` | Reads whether an SMS arrived. `{id}` → `{state}` | none |
| `mocean/send-code@1` | Texts a number a code that Mocean makes and keeps, to prove who holds it. `{to, brand, digits?, expiresInSeconds?, sender?}` → `{status, requestId?}` | `sms.send` |
| `mocean/check-code@1` | Checks the code a person typed. A wrong one is an answer, not an error; after three wrong ones, or once the code was used, it is a conflict or not_found. `{requestId, code}` → `{valid}` | `mocean.verify` |
| `mocean/get-balance@1` | Reads the account's balance. `{}` → `{balance}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Mocean's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. Mocean says most refusals in a number inside the answer, and the same number means different things in its SMS and its verification calls: each is mapped by its own table.

## Connection

`mocean`, provider `mocean`:

- `apiToken`: The API token (secret).
- `sender`: The sender's name or number, when a step gives none.
- `apiBase`: Optional. Default https://rest.moceanapi.com/rest/2; the tests point it at the fake.

```bash
blokctl connection add mocean --name mocean --field apiToken=<apiToken>
```

## Writing twice

Mocean takes no idempotency key. So `send-sms`, `send-code` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "sendSms", "node": "mocean/send-sms@1", "inputs": { "to": "+60123456789", "text": "Hi", "sender": "ACME" }, "connect": { "mocean": "mocean" } }
```

```json
{ "name": "getSmsStatus", "node": "mocean/get-sms-status@1", "inputs": { "id": "cust1" }, "connect": { "mocean": "mocean" } }
```

```json
{ "name": "sendCode", "node": "mocean/send-code@1", "inputs": { "to": "60123456789", "brand": "ACME", "digits": 6 }, "connect": { "mocean": "mocean" } }
```

```json
{ "name": "checkCode", "node": "mocean/check-code@1", "inputs": { "requestId": "r1", "code": "123456" }, "connect": { "mocean": "mocean" } }
```

```json
{ "name": "getBalance", "node": "mocean/get-balance@1", "inputs": {}, "connect": { "mocean": "mocean" } }
```

## Use it

`examples/mocean-send-sms.json` is ejected as `workflows/v1/mocean-send-sms/mocean-send-sms.json`: `POST /mocean/send-sms` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://moceanapi.com/docs/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
