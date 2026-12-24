# x

Publish, delete and search posts on X (Twitter) through the X API v2.

| Node | What it does | Effects |
|---|---|---|
| `x/create-post@1` | Publishes a post, a reply or a quote as the token's user. `{text, replyTo?, quote?, mediaIds?}` → `{status, id?, url?}` | `x.post` |
| `x/delete-post@1` | Deletes one of the user's posts. `{postId}` → `{deleted}` | `x.post` |
| `x/search-posts@1` | Searches the posts of the last 7 days, newest first, a page at a time. `{query, limit?, sinceId?, cursor?}` → `{posts, cursor}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in X's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. `quota_exceeded` is X's 402: the account has no credits left.

## Connection

`x`, provider `x`:

- `accessToken`: An OAuth 2.0 user access token with tweet.write, tweet.read and users.read (secret). Search also takes an app-only bearer token.
- `apiBase`: Optional. Default https://api.x.com; the tests point it at the fake.

```bash
blokctl connection add x --name x --field accessToken=<accessToken>
```

## Writing twice

X takes no idempotency key. So `create-post` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_posted"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "createPost", "node": "x/create-post@1", "inputs": { "text": "BLOK 3 is out", "replyTo": "1346" }, "connect": { "x": "x" } }
```

```json
{ "name": "deletePost", "node": "x/delete-post@1", "inputs": { "postId": "1445" }, "connect": { "x": "x" } }
```

```json
{ "name": "searchPosts", "node": "x/search-posts@1", "inputs": { "query": "blok" }, "connect": { "x": "x" } }
```

## Use it

`examples/x-create-post.json` is ejected as `workflows/v1/x-create-post/x-create-post.json`: `POST /x/create-post` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.x.com/x-api/posts/create-post) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
