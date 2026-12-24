# ntfy

Push notifications to phones and desktops through ntfy, hosted or your own server: publish, attach files, schedule, read and remove.

| Node | What it does | Effects |
|---|---|---|
| `ntfy/publish-message@1` | Sends a notification to whoever follows a topic, now or later. `{topic, message, title?, priority?, tags?, sequenceId?, markdown?, openUrl?, fileUrl?, sendAt?, buttons?}` → `{status, id?, sequenceId?}` | `ntfy.send` |
| `ntfy/publish-file@1` | Sends a notification with a file you hold, 15 MB at most on ntfy.sh. `{topic, filename, contentBase64, message?, title?, priority?, tags?, sequenceId?}` → `{status, id?, sequenceId?, fileUrl?}` | `ntfy.send` |
| `ntfy/list-messages@1` | Reads the messages a topic still keeps (12 hours on ntfy.sh), oldest first. `{topic, since?, scheduled?}` → `{messages}` | none |
| `ntfy/delete-message@1` | Removes a notification from the phones that got it, or cancels one that is scheduled. `{topic, sequenceId}` → `{deleted}` | `ntfy.send` |

Errors are the catalog's common codes (STANDARD.md), the message in ntfy's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`ntfy`, provider `ntfy`, optional: without it the nodes call the public API:

- `accessToken`: An access token (tk_...), for a protected topic (secret). Give it, or username and password.
- `username`: For basic authentication.
- `password`: Its password (secret).
- `apiBase`: Optional. Your own server's address; default https://ntfy.sh.

```bash
blokctl connection add ntfy --name ntfy 
```

On ntfy.sh a topic is public: pick a name nobody guesses and send no secret in it, or reserve the topic. Your own server can ask for a login.

## Writing twice

ntfy takes no idempotency key. So `publish-message`, `publish-file` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "publishMessage", "node": "ntfy/publish-message@1", "inputs": { "topic": "loja", "message": "oi", "title": "Pedido", "priority": 4, "tags": [ "tada" ], "sequenceId": "s1", "openUrl": "https://example.com/42", "sendAt": "2026-02-02T02:40:00Z", "buttons": [ { "label": "Ver", "url": "https://example.com/42" } ] }, "connect": { "ntfy": "ntfy" } }
```

```json
{ "name": "publishFile", "node": "ntfy/publish-file@1", "inputs": { "topic": "loja", "filename": "ação.txt", "contentBase64": "b2k=", "message": "Olá", "tags": [ "a", "b" ] }, "connect": { "ntfy": "ntfy" } }
```

```json
{ "name": "listMessages", "node": "ntfy/list-messages@1", "inputs": { "topic": "loja", "since": "2026-02-02T02:40:00Z" }, "connect": { "ntfy": "ntfy" } }
```

```json
{ "name": "deleteMessage", "node": "ntfy/delete-message@1", "inputs": { "topic": "loja", "sequenceId": "s1" }, "connect": { "ntfy": "ntfy" } }
```

## Use it

`examples/ntfy-publish-message.json` is ejected as `workflows/v1/ntfy-publish-message/ntfy-publish-message.json`: `POST /ntfy/publish-message` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.ntfy.sh/publish/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
