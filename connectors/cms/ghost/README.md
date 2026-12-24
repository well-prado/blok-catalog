# ghost

Write and list Ghost posts and add newsletter members, through the Admin API.

| Node | What it does | Effects |
|---|---|---|
| `ghost/create-post@1` | Writes a post from HTML: a draft, a published one or a scheduled one. `{title, html, status?, publishAt?, tags?, excerpt?, featureImage?, slug?}` → `{status, post?}` | `ghost.write` |
| `ghost/list-posts@1` | Lists posts, the newest first, a page at a time. `{filter?, limit?, page?}` → `{posts, total, more}` | none |
| `ghost/create-member@1` | Adds a member to the newsletter; an address that is there is invalid_input, in Ghost's words. `{email, name?, labels?, note?}` → `{status, id?}` | `ghost.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Ghost's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`ghost`, provider `ghost`:

- `url`: The admin domain, e.g. https://blog.example.com or https://name.ghost.io.
- `adminKey`: A custom integration's Admin API key, id:secret (secret).

```bash
blokctl connection add ghost --name ghost --field url=<url> --field adminKey=<adminKey>
```

## Writing twice

Ghost takes no idempotency key. So `create-post`, `create-member` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createPost", "node": "ghost/create-post@1", "inputs": { "title": "Hello", "html": "<p>Hi</p>", "tags": [ "News" ] }, "connect": { "ghost": "ghost" } }
```

```json
{ "name": "listPosts", "node": "ghost/list-posts@1", "inputs": { "filter": "status:draft" }, "connect": { "ghost": "ghost" } }
```

```json
{ "name": "createMember", "node": "ghost/create-member@1", "inputs": { "email": "ada@example.com", "name": "Ada" }, "connect": { "ghost": "ghost" } }
```

## Use it

`examples/ghost-create-post.json` is ejected as `workflows/v1/ghost-create-post/ghost-create-post.json`: `POST /ghost/create-post` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.ghost.org/admin-api) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
