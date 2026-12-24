# iterable

Keep Iterable's users up to date, track their events and send them campaigns.

| Node | What it does | Effects |
|---|---|---|
| `iterable/upsert-user@1` | Creates a user or merges fields into the one that is there. `{email?, userId?, fields?, mergeNested?}` → `{updated}` | `iterable.write` |
| `iterable/track-event@1` | Records something a user did. `{event, email?, userId?, fields?, eventId?, at?}` → `{tracked}` | `iterable.track` |
| `iterable/send-email@1` | Sends a triggered campaign to one person. `{campaignId, email, fields?, sendAt?, onlyOnce?}` → `{status}` | `email.send` |

Errors are the catalog's common codes (STANDARD.md), the message in Iterable's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`iterable`, provider `iterable`:

- `apiKey`: A server-side API key (secret).
- `apiBase`: Optional. Default https://api.iterable.com; the European data center is https://api.eu.iterable.com.

```bash
blokctl connection add iterable --name iterable --field apiKey=<apiKey>
```

## Writing twice

Iterable takes no idempotency key. So `send-email` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "upsertUser", "node": "iterable/upsert-user@1", "inputs": { "email": "ada@example.com", "fields": { "plan": "pro" } }, "connect": { "iterable": "iterable" } }
```

```json
{ "name": "trackEvent", "node": "iterable/track-event@1", "inputs": { "event": "Signed up", "email": "ada@example.com", "eventId": "e1" }, "connect": { "iterable": "iterable" } }
```

```json
{ "name": "sendEmail", "node": "iterable/send-email@1", "inputs": { "campaignId": 77, "email": "ada@example.com", "fields": { "code": "1234" } }, "connect": { "iterable": "iterable" } }
```

## Use it

`examples/iterable-upsert-user.json` is ejected as `workflows/v1/iterable-upsert-user/iterable-upsert-user.json`: `POST /iterable/upsert-user` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://api.iterable.com/api/docs) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
