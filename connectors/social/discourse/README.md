# discourse

Open topics, reply and search on a Discourse forum.

| Node | What it does | Effects |
|---|---|---|
| `discourse/create-topic@1` | Opens a topic. `{title, text, categoryId?, tags?}` → `{status, topicId?, postId?, slug?}` | `discourse.post` |
| `discourse/reply-topic@1` | Replies in a topic. `{topicId, text, replyToPost?}` → `{status, postId?}` | `discourse.post` |
| `discourse/search@1` | Searches topics and posts. `{query, page?}` → `{topics, posts}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Discourse's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`discourse`, provider `discourse`:

- `url`: The forum's address.
- `apiKey`: An API key (secret): Admin, API.
- `username`: The user who acts, e.g. system.

```bash
blokctl connection add discourse --name discourse --field url=<url> --field apiKey=<apiKey> --field username=<username>
```

## Writing twice

Discourse takes no idempotency key. So `create-topic`, `reply-topic` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createTopic", "node": "discourse/create-topic@1", "inputs": { "title": "Release notes for May", "text": "All of it" }, "connect": { "discourse": "discourse" } }
```

```json
{ "name": "replyTopic", "node": "discourse/reply-topic@1", "inputs": { "topicId": 4, "text": "Thanks" }, "connect": { "discourse": "discourse" } }
```

```json
{ "name": "search", "node": "discourse/search@1", "inputs": { "query": "release" }, "connect": { "discourse": "discourse" } }
```

## Use it

`examples/discourse-create-topic.json` is ejected as `workflows/v1/discourse-create-topic/discourse-create-topic.json`: `POST /discourse/create-topic` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.discourse.org) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
