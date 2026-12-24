# bluesky

Post on Bluesky with images, links, mentions and hashtags; reply, delete, and read posts, profiles and notifications.

| Node | What it does | Effects |
|---|---|---|
| `bluesky/create-post@1` | Publishes a post, or a reply, with images or a link's card. `{text, images?, link?, replyTo?, langs?, createdAt?}` → `{status, uri?, cid?, url?}` | `bluesky.post` |
| `bluesky/delete-post@1` | Deletes a post of the account; one that is not there is fine. `{uri}` → `{status}` | `bluesky.post` |
| `bluesky/get-profile@1` | Reads an account's public profile. `{actor}` → `{did, handle, name, description, followers, follows, posts, avatarUrl}` | none |
| `bluesky/list-posts@1` | Lists an account's posts, the newest first, without what it reposted. `{actor, replies?, limit?, cursor?}` → `{posts, nextCursor}` | none |
| `bluesky/search-posts@1` | Finds public posts by their words. `{query, sort?, limit?, cursor?}` → `{posts, nextCursor}` | none |
| `bluesky/list-notifications@1` | Lists what others did with the account: replies, mentions, quotes, likes, new followers. `{reasons?, limit?, cursor?}` → `{notifications, nextCursor}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Bluesky's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`bluesky`, provider `bluesky`:

- `identifier`: The account's handle (loja.bsky.social) or e-mail.
- `appPassword`: An app password (secret), from Settings > Privacy and security > App passwords.
- `apiBase`: Your own PDS; default https://bsky.social.

```bash
blokctl connection add bluesky --name bluesky --field identifier=<identifier> --field appPassword=<appPassword>
```

Links, #hashtags and @handles in the text become clickable, as in the app. A post has 300 characters at most, up to 4 images, and either
images or a link's card. The nodes sign in with the app password and keep the session until it ends, since Bluesky limits sign-ins.

## Writing twice

Bluesky takes no idempotency key. So `create-post` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createPost", "node": "bluesky/create-post@1", "inputs": { "text": "Ação já! https://example.com/a. #promo", "langs": [ "pt-BR" ], "createdAt": "2026-01-01T00:00:00Z", "images": [ { "contentBase64": "aGk=", "alt": "Um gato", "contentType": "image/png" } ] }, "connect": { "bluesky": "bluesky" } }
```

```json
{ "name": "deletePost", "node": "bluesky/delete-post@1", "inputs": { "uri": "at://did:plc:loja/app.bsky.feed.post/3k1" }, "connect": { "bluesky": "bluesky" } }
```

```json
{ "name": "getProfile", "node": "bluesky/get-profile@1", "inputs": { "actor": "bsky.app" }, "connect": { "bluesky": "bluesky" } }
```

```json
{ "name": "listPosts", "node": "bluesky/list-posts@1", "inputs": { "actor": "bsky.app", "limit": 2 }, "connect": { "bluesky": "bluesky" } }
```

```json
{ "name": "searchPosts", "node": "bluesky/search-posts@1", "inputs": { "query": "blok", "limit": 2 }, "connect": { "bluesky": "bluesky" } }
```

```json
{ "name": "listNotifications", "node": "bluesky/list-notifications@1", "inputs": { "reasons": [ "reply", "mention" ], "limit": 5 }, "connect": { "bluesky": "bluesky" } }
```

## Use it

`examples/bluesky-create-post.json` is ejected as `workflows/v1/bluesky-create-post/bluesky-create-post.json`: `POST /bluesky/create-post` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.bsky.app/docs/get-started) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
