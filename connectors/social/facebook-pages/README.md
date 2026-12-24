# facebook-pages

Publish posts and photos on a Facebook Page, list its posts and answer comments through the Graph API.

| Node | What it does | Effects |
|---|---|---|
| `facebook-pages/create-post@1` | Publishes a text post on the Page, with a link if given, now or at a scheduled time. `{pageId, message, link?, publishAt?}` → `{status, id?}` | `facebook.post` |
| `facebook-pages/create-photo-post@1` | Publishes a photo from a public URL on the Page. `{pageId, imageUrl, caption?}` → `{status, photoId?, postId?}` | `facebook.post` |
| `facebook-pages/list-posts@1` | Lists the Page's posts, newest first, a page at a time. `{pageId, limit?, cursor?}` → `{posts, cursor}` | none |
| `facebook-pages/reply-comment@1` | Answers a comment, or comments on a post, as the Page. `{objectId, message}` → `{status, id?}` | `facebook.post` |

Errors are the catalog's common codes (STANDARD.md), the message in the Facebook Graph API's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`facebook-pages`, provider `facebook-pages`:

- `accessToken`: A Page access token with pages_manage_posts, pages_read_engagement and pages_manage_engagement (secret).
- `apiBase`: Optional. Default https://graph.facebook.com/v27.0; the tests point it at the fake.

```bash
blokctl connection add facebook-pages --name facebook-pages --field accessToken=<accessToken>
```

## Writing twice

the Facebook Graph API takes no idempotency key. So `create-post`, `create-photo-post`, `reply-comment` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_posted"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "createPost", "node": "facebook-pages/create-post@1", "inputs": { "pageId": "1010", "message": "BLOK 3 is out", "link": "https://example.com" }, "connect": { "facebook-pages": "facebook-pages" } }
```

```json
{ "name": "createPhotoPost", "node": "facebook-pages/create-photo-post@1", "inputs": { "pageId": "1010", "imageUrl": "https://example.com/a.jpg", "caption": "Hi" }, "connect": { "facebook-pages": "facebook-pages" } }
```

```json
{ "name": "listPosts", "node": "facebook-pages/list-posts@1", "inputs": { "pageId": "1010" }, "connect": { "facebook-pages": "facebook-pages" } }
```

```json
{ "name": "replyComment", "node": "facebook-pages/reply-comment@1", "inputs": { "objectId": "1010_55", "message": "Thanks!" }, "connect": { "facebook-pages": "facebook-pages" } }
```

## Use it

`examples/facebook-pages-create-post.json` is ejected as `workflows/v1/facebook-pages-create-post/facebook-pages-create-post.json`: `POST /facebook-pages/create-post` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.facebook.com/docs/pages-api/posts) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
