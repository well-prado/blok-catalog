# wordpress

Create, update and list WordPress posts and pages, and upload media, through the WordPress REST API.

| Node | What it does | Effects |
|---|---|---|
| `wordpress/create-post@1` | Creates a post or a page, as a draft unless status says otherwise. `{title, content?, type?, status?, date?, excerpt?, slug?, categoryIds?, tagIds?, featuredMediaId?}` → `{status, id?, url?, postStatus?}` | `wordpress.write` |
| `wordpress/update-post@1` | Changes a post or a page. Repeating it writes the same values again. `{postId, type?, title?, content?, excerpt?, status?, featuredMediaId?}` → `{id, url, postStatus}` | `wordpress.write` |
| `wordpress/list-posts@1` | Lists posts or pages, newest first, a page at a time. `{type?, search?, status?, after?, page?, limit?}` → `{posts, total, pages}` | none |
| `wordpress/upload-media@1` | Uploads a file to the media library. `{fileName, contentType, contentBase64, altText?}` → `{status, id?, url?}` | `wordpress.write` |
| `wordpress/get-post@1` | Reads a post or a page, with its text as it is edited. `{type?, postId}` → `{id, title, content, excerpt, slug, url, postStatus, publishedAt, categoryIds, tagIds, featuredMediaId, meta}` | none |
| `wordpress/delete-post@1` | Puts a post or a page in the trash, or erases it for good. `{type?, postId, forever?}` → `{deleted}` | `wordpress.delete` |
| `wordpress/ensure-term@1` | Answers the id of a category or a tag with this name, creating it when there is none. `{taxonomy, name, description?, parentId?}` → `{termId, created}` | `wordpress.write` |
| `wordpress/list-terms@1` | Lists the categories or tags, by name. `{taxonomy, search?, page?, limit?}` → `{terms, total, pages}` | none |
| `wordpress/list-comments@1` | Lists comments, the newest first, of a post or that wait for approval. `{postId?, status?, after?, page?, limit?}` → `{comments, total, pages}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in WordPress's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`wordpress`, provider `wordpress`:

- `siteUrl`: The site's URL, https only (the password travels as Basic auth).
- `user`: A user who may publish.
- `appPassword`: An application password of that user (secret).

```bash
blokctl connection add wordpress --name wordpress --field siteUrl=<siteUrl> --field user=<user> --field appPassword=<appPassword>
```

## Writing twice

WordPress takes no idempotency key. So `create-post`, `upload-media` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "createPost", "node": "wordpress/create-post@1", "inputs": { "title": "Hello", "content": "<p>Hi</p>", "status": "publish" }, "connect": { "wordpress": "wordpress" } }
```

```json
{ "name": "updatePost", "node": "wordpress/update-post@1", "inputs": { "postId": 12, "status": "publish" }, "connect": { "wordpress": "wordpress" } }
```

```json
{ "name": "listPosts", "node": "wordpress/list-posts@1", "inputs": { "search": "hello" }, "connect": { "wordpress": "wordpress" } }
```

```json
{ "name": "uploadMedia", "node": "wordpress/upload-media@1", "inputs": { "fileName": "ação.png", "contentType": "image/png", "contentBase64": "aGVsbG8=", "altText": "Hi" }, "connect": { "wordpress": "wordpress" } }
```

## Use it

`examples/wordpress-create-post.json` is ejected as `workflows/v1/wordpress-create-post/wordpress-create-post.json`: `POST /wordpress/create-post` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.wordpress.org/rest-api/reference/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## More steps

```json
{ "name": "getPost", "node": "wordpress/get-post@1", "inputs": { "postId": 4 }, "connect": { "wordpress": "wordpress" } }
```

```json
{ "name": "deletePost", "node": "wordpress/delete-post@1", "inputs": { "postId": 4, "type": "pages" }, "connect": { "wordpress": "wordpress" } }
```

```json
{ "name": "ensureTerm", "node": "wordpress/ensure-term@1", "inputs": { "taxonomy": "tags", "name": "news" }, "connect": { "wordpress": "wordpress" } }
```

```json
{ "name": "listTerms", "node": "wordpress/list-terms@1", "inputs": { "taxonomy": "categories" }, "connect": { "wordpress": "wordpress" } }
```

```json
{ "name": "listComments", "node": "wordpress/list-comments@1", "inputs": { "status": "hold" }, "connect": { "wordpress": "wordpress" } }
```

## Changelog

- 0.2.0: `wordpress/get-post@1`, `wordpress/delete-post@1`, `wordpress/ensure-term@1`, `wordpress/list-terms@1` and `wordpress/list-comments@1`.
- 0.1.3: upload-media sends the file as a form: WordPress refused every upload before (CAT-56).
- 0.1.0: first release.
