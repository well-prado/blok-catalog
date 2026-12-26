# seven

Send SMS with seven (formerly sms77), as sms/send@1.

| Node | What it does | Effects |
|---|---|---|
| `seven/send-sms@1` | Sends an SMS. `{to, text, sender?, label?}` → `{status, id?, price?, parts?}` | `seven.sms` |
| `seven/get-balance@1` | Reads the account's credit. `{}` → `{amount, currency}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in seven's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. seven answers most refusals with HTTP 200 and a code of its own: 500 (no credit) is `quota_exceeded`, 900 `unauthorized`.

## Connection

`seven`, provider `seven`:

- `apiKey`: The API key (secret).
- `apiBase`: Optional. Default https://gateway.seven.io/api; the tests point it at the fake.

```bash
blokctl connection add seven --name seven --field apiKey=<apiKey>
```

## Writing twice

seven takes no idempotency key. So `send-sms` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "sendSms", "node": "seven/send-sms@1", "inputs": { "to": "+5511999990000", "text": "Your code is 1234" }, "connect": { "seven": "seven" } }
```

```json
{ "name": "getBalance", "node": "seven/get-balance@1", "inputs": {}, "connect": { "seven": "seven" } }
```

## Use it

`examples/seven-send-sms.json` is ejected as `workflows/v1/seven-send-sms/seven-send-sms.json`: `POST /seven/send-sms` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.seven.io/en/rest-api/endpoints/sms) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.2 (Plane CAT-104): `seven/get-balance@1` with a wrong key is `unauthorized`; it answered an empty balance.
- 0.1.0: first release.
