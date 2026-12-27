# facebook-pages

Publish posts and photos on a Facebook Page, list its posts and answer comments through the Graph API.

| Node | What it does | Effects |
|---|---|---|
| `facebook-pages/create-post@1` | Publishes a text post on the Page, with a link if given, now or at a scheduled time. `{pageId, message, link?, publishAt?}` → `{status, id?}` | `facebook.post` |
| `facebook-pages/create-photo-post@1` | Publishes a photo from a public URL on the Page. `{pageId, imageUrl, caption?}` → `{status, photoId?, postId?}` | `facebook.post` |
| `facebook-pages/list-posts@1` | Lists the Page's posts, newest first, a page at a time. `{pageId, limit?, cursor?}` → `{posts, cursor}` | none |
| `facebook-pages/reply-comment@1` | Answers a comment, or comments on a post, as the Page. `{objectId, message}` → `{status, id?}` | `facebook.post` |
| `facebook-pages/list-comments@1` | Lists a post's comments, the newest first. `{postId, limit?, cursor?}` → `{comments, cursor}` | none |
| `facebook-pages/delete-post@1` | Deletes a post, or a comment. `{postId}` → `{deleted}` | `facebook.delete` |
| `facebook-pages/send-message@1` | Answers a person on Messenger, within 24 hours of what they wrote. `{recipientId, text, quickReplies?}` → `{status, messageId?}` | `facebook.send` |
| `facebook-pages/confirm-webhook@1` | Answers the request Meta makes to a webhook's address before it uses it: checks its verify token and gives the challenge back. `{query}` → `{$http}` | none |
| `facebook-pages/verify-webhook@1` | Checks the X-Hub-Signature-256 of a webhook and answers its events, one by one: messages and changes. `{signature, body}` → `{object, events}` | none |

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

## More steps

A webhook needs two routes at one address: `GET` runs `confirm-webhook` with `{"query": "${request.query}"}` and answers its output, and
`POST` runs `verify-webhook`.

`send-message` needs the permission `pages_messaging`.

Connection fields added in this version:

- `appSecret`: Optional. The Meta app's secret (secret), for verify-webhook.
- `verifyToken`: Optional. The words you typed as the webhook's verify token (secret), for confirm-webhook.

```json
{ "name": "listComments", "node": "facebook-pages/list-comments@1", "inputs": { "postId": "1_2" }, "connect": { "facebook-pages": "facebook-pages" } }
```

```json
{ "name": "deletePost", "node": "facebook-pages/delete-post@1", "inputs": { "postId": "1_2" }, "connect": { "facebook-pages": "facebook-pages" } }
```

```json
{ "name": "sendMessage", "node": "facebook-pages/send-message@1", "inputs": { "recipientId": "9", "text": "Hi" }, "connect": { "facebook-pages": "facebook-pages" } }
```

```json
{ "name": "confirmWebhook", "node": "facebook-pages/confirm-webhook@1", "inputs": { "query": "${request.query}" }, "connect": { "facebook-pages": "facebook-pages" } }
```

```json
{ "name": "verifyWebhook", "node": "facebook-pages/verify-webhook@1", "inputs": { "signature": "${request.headers.x-hub-signature-256}", "body": "${request.rawBody}" }, "connect": { "facebook-pages": "facebook-pages" } }
```

## Signing in

`blokctl connection connect facebook-pages --connector facebook-pages` signs you in to Facebook and, when you manage more
than one Page, asks which one. The step names the account like any connection. BLOK keeps that Page's token, which has no
end date; it stops when you change your password, leave the Page or remove the app, and the account then says `reconnect`.
It needs a BLOK newer than beta.41.

1. Make an app at developers.facebook.com with Facebook Login, and keep its id and secret as `clientId` and `clientSecret`
   in the connection `facebook-pages-app`.
2. Meta sends people back to `https` addresses. Register `https://<your app>/.well-known/blok/oauth/callback` under Valid
   OAuth Redirect URIs, and connect through the published app: add `--url https://<your app>` and `--db`.
3. People with no role in the app can sign in only after Meta's App Review of its permissions.

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`). An app on Facebook Login for
Business also names its configuration: `"authorizeParams": { "config_id": ".." }` in the account of blok.json. What Meta
does not send, `appSecret` and `verifyToken`, stays in an ordinary connection with the account's name.

A token pasted with `blokctl connection add` works as before. See [Meta's page on long-lived
tokens](https://developers.facebook.com/docs/facebook-login/guides/access-tokens/get-long-lived).

## Changelog

- 0.3.0: `blokctl connection connect` signs in with Meta, and BLOK keeps the token (Plane CAT-108).
- 0.2.1: how to get a token that does not end, and `auth` in `connector.json` (Plane CAT-105).
- 0.2.0: `facebook-pages/list-comments@1`, `facebook-pages/delete-post@1`, `facebook-pages/send-message@1`, `facebook-pages/confirm-webhook@1` and `facebook-pages/verify-webhook@1`.
- 0.1.0: first release.
