# twist

Open Twist threads, comment on them and list a channel's.

| Node | What it does | Effects |
|---|---|---|
| `twist/create-thread@1` | Opens a thread in a channel. `{channelId, title, content, recipients?}` → `{status, thread?}` | `twist.write` |
| `twist/add-comment@1` | Answers a thread, and closes or reopens it when asked. `{threadId, content, recipients?, action?}` → `{status, id?}` | `twist.write` |
| `twist/list-threads@1` | Lists a channel's threads, the last updated first. `{channelId, limit?, newerThan?}` → `{threads}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Twist's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`twist`, provider `twist`:

- `accessToken`: An OAuth 2 access token or an integration's test token (secret).
- `apiBase`: Optional. Default https://api.twist.com/api/v3; the tests point it at the fake.

```bash
blokctl connection add twist --name twist --field accessToken=<accessToken>
```

## Writing twice

Twist takes no idempotency key. So `create-thread`, `add-comment` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` or `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createThread", "node": "twist/create-thread@1", "inputs": { "channelId": "6984", "title": "Deploys", "content": "Done", "recipients": [ 10 ] }, "connect": { "twist": "twist" } }
```

```json
{ "name": "addComment", "node": "twist/add-comment@1", "inputs": { "threadId": "32038", "content": "OK", "action": "close" }, "connect": { "twist": "twist" } }
```

```json
{ "name": "listThreads", "node": "twist/list-threads@1", "inputs": { "channelId": "6984" }, "connect": { "twist": "twist" } }
```

## Use it

`examples/twist-create-thread.json` is ejected as `workflows/v1/twist-create-thread/twist-create-thread.json`: `POST /twist/create-thread` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.twist.com/v3/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
