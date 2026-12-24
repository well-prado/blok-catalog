# disqus

Read, answer and moderate the comments of a site that uses Disqus.

| Node | What it does | Effects |
|---|---|---|
| `disqus/list-comments@1` | Lists the comments of a site, or of one page of it, the newest first. `{forum, threadId?, show?, since?, cursor?, limit?}` → `{comments, nextCursor}` | none |
| `disqus/list-threads@1` | Lists a site's pages that have comments, the newest first. `{forum, url?, since?, cursor?, limit?}` → `{threads, nextCursor}` | none |
| `disqus/get-forum@1` | Reads a site's settings page: its name and address. `{forum}` → `{forum, name, url}` | none |
| `disqus/reply@1` | Answers a comment, or comments on a page, as the moderator. `{text, parentId?, threadId?}` → `{status, comment?}` | `disqus.write` |
| `disqus/moderate@1` | Approves comments, marks them as spam, removes them or brings them back. `{commentIds, action}` → `{commentIds}` | `disqus.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Disqus's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. Disqus answers HTTP 400 to almost everything and says what in a code of its own: 13 and 14 are `rate_limited`, 12, 17 and 22 `forbidden`.

## Connection

`disqus`, provider `disqus`:

- `secretKey`: The API application's secret key (secret).
- `accessToken`: Its access token (secret): it acts as the moderator who made the application.
- `apiBase`: Optional. Default https://disqus.com/api/3.0; the tests point it at the fake.

```bash
blokctl connection add disqus --name disqus --field secretKey=<secretKey> --field accessToken=<accessToken>
```

## Writing twice

Disqus takes no idempotency key. So `reply` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "listComments", "node": "disqus/list-comments@1", "inputs": { "forum": "bobross", "show": [ "unapproved", "spam" ] }, "connect": { "disqus": "disqus" } }
```

```json
{ "name": "listThreads", "node": "disqus/list-threads@1", "inputs": { "forum": "bobross", "url": "https://example.com/a" }, "connect": { "disqus": "disqus" } }
```

```json
{ "name": "getForum", "node": "disqus/get-forum@1", "inputs": { "forum": "bobross" }, "connect": { "disqus": "disqus" } }
```

```json
{ "name": "reply", "node": "disqus/reply@1", "inputs": { "text": "Hi", "parentId": "5" }, "connect": { "disqus": "disqus" } }
```

```json
{ "name": "moderate", "node": "disqus/moderate@1", "inputs": { "commentIds": [ "1", "2" ], "action": "approve" }, "connect": { "disqus": "disqus" } }
```

## Use it

`examples/disqus-list-comments.json` is ejected as `workflows/v1/disqus-list-comments/disqus-list-comments.json`: `POST /disqus/list-comments` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://disqus.com/api/docs/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
