# vero

Keep your users in Vero, track what they do and stop or restart their messages.

| Node | What it does | Effects |
|---|---|---|
| `vero/upsert-user@1` | Creates a user, or changes the properties given. Safe to repeat. `{userId, email?, properties?, onlyExisting?}` → `{status}` | `vero.write` |
| `vero/track-event@1` | Tells Vero that a user did something, which can start a journey; it creates the user if needed. `{userId, email?, event, data?, at?}` → `{status}` | `vero.write` |
| `vero/edit-tags@1` | Puts tags on a user and takes others off. `{userId, add?, remove?}` → `{status}` | `vero.write` |
| `vero/unsubscribe-user@1` | Stops every message to a user. `{userId}` → `{status}` | `vero.write` |
| `vero/resubscribe-user@1` | Lets a user who had unsubscribed get messages again. Only with their consent. `{userId}` → `{status}` | `vero.write` |
| `vero/delete-user@1` | Deletes a user with their properties and history, for good. `{userId}` → `{status}` | `vero.delete` |

Errors are the catalog's common codes (STANDARD.md), the message in Vero's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`vero`, provider `vero`:

- `apiKey`: The Tracking API Key, called Auth Token in Vero 1.0 (secret): Settings > Project > API Keys.
- `apiBase`: Optional. Default https://api.getvero.com/api/v2; the tests point it at the fake.

```bash
blokctl connection add vero --name vero --field apiKey=<apiKey>
```

## Writing twice

Vero takes no idempotency key. So `track-event` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_tracked"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "upsertUser", "node": "vero/upsert-user@1", "inputs": { "userId": "u1", "email": "ana@example.com", "properties": { "plan": "pro" } }, "connect": { "vero": "vero" } }
```

```json
{ "name": "trackEvent", "node": "vero/track-event@1", "inputs": { "userId": "u1", "event": "Bought", "data": { "product": "Shirt" } }, "connect": { "vero": "vero" } }
```

```json
{ "name": "editTags", "node": "vero/edit-tags@1", "inputs": { "userId": "u1", "add": [ "vip" ] }, "connect": { "vero": "vero" } }
```

```json
{ "name": "unsubscribeUser", "node": "vero/unsubscribe-user@1", "inputs": { "userId": "u1" }, "connect": { "vero": "vero" } }
```

```json
{ "name": "resubscribeUser", "node": "vero/resubscribe-user@1", "inputs": { "userId": "u1" }, "connect": { "vero": "vero" } }
```

```json
{ "name": "deleteUser", "node": "vero/delete-user@1", "inputs": { "userId": "u1" }, "connect": { "vero": "vero" } }
```

## Use it

`examples/vero-upsert-user.json` is ejected as `workflows/v1/vero-upsert-user/vero-upsert-user.json`: `POST /vero/upsert-user` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://help.getvero.com/api-reference/overview) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
