# thehive

Raise TheHive 5 alerts, open cases and comment on them.

| Node | What it does | Effects |
|---|---|---|
| `thehive/create-alert@1` | Raises an alert with what was seen. `{type, source, sourceRef, title, description, severity?, tags?, observables?, caseTemplate?}` → `{id, status}` | `thehive.write` |
| `thehive/create-case@1` | Opens a case. `{title, description, severity?, tags?, assignee?, caseTemplate?, tasks?}` → `{status, id?, number?}` | `thehive.write` |
| `thehive/comment-case@1` | Comments on a case. `{caseId, message}` → `{status, id?}` | `thehive.write` |

Errors are the catalog's common codes (STANDARD.md), the message in TheHive's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`thehive`, provider `thehive`:

- `url`: The server's address.
- `apiKey`: The API key of the user who acts (secret).
- `organisation`: Optional. The organisation, when the user has more than one.

```bash
blokctl connection add thehive --name thehive --field url=<url> --field apiKey=<apiKey>
```

An alert is known by its `type`, `source` and `sourceRef`: TheHive refuses a second one with the same three, so a retried step never raises
two. The refusal is `invalid_input` or `conflict`, in TheHive's words.

## Writing twice

TheHive takes no idempotency key. So `create-case`, `comment-case` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createAlert", "node": "thehive/create-alert@1", "inputs": { "type": "siem", "source": "waf", "sourceRef": "42", "title": "Scan", "description": "Many 404s", "observables": [ { "dataType": "ip", "data": "192.0.2.1" } ] }, "connect": { "thehive": "thehive" } }
```

```json
{ "name": "createCase", "node": "thehive/create-case@1", "inputs": { "title": "Phishing", "description": "Seen", "severity": "high", "tasks": [ "Block" ] }, "connect": { "thehive": "thehive" } }
```

```json
{ "name": "commentCase", "node": "thehive/comment-case@1", "inputs": { "caseId": "7", "message": "Blocked" }, "connect": { "thehive": "thehive" } }
```

## Use it

`examples/thehive-create-alert.json` is ejected as `workflows/v1/thehive-create-alert/thehive-create-alert.json`: `POST /thehive/create-alert` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.strangebee.com/thehive/api-docs/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
