# instagram

Publish images, reels, stories and carousels on an Instagram professional account and read its media, through Meta's Instagram API.

| Node | What it does | Effects |
|---|---|---|
| `instagram/create-media@1` | Prepares an image, a reel, a story or a carousel from public URLs, and answers the container publish-media takes. Nothing shows until it is published. `{accountId, imageUrl?, videoUrl?, type?, children?, caption?, altText?, carouselItem?}` → `{id}` | `instagram.media` |
| `instagram/get-media-status@1` | Says whether a container is ready to publish. `{containerId}` → `{mediaStatus, ready}` | none |
| `instagram/publish-media@1` | Publishes a ready container. `{accountId, containerId}` → `{status, id?}` | `instagram.post` |
| `instagram/list-media@1` | Lists the account's published media, newest first, a page at a time. `{accountId, limit?, cursor?}` → `{media, cursor}` | none |
| `instagram/list-comments@1` | Lists the comments of a post or reel. `{mediaId, limit?, cursor?}` → `{comments, cursor}` | none |
| `instagram/reply-comment@1` | Answers a comment, under it. `{commentId, text}` → `{status, commentId?}` | `instagram.write` |
| `instagram/send-message@1` | Answers a direct message within 24 hours of it, or writes once to who left a comment. `{recipientId?, commentId?, text}` → `{status, messageId?}` | `instagram.send` |
| `instagram/confirm-webhook@1` | Answers the request Meta makes to a webhook's address before it uses it: checks its verify token and gives the challenge back. `{query}` → `{$http}` | none |
| `instagram/verify-webhook@1` | Checks the X-Hub-Signature-256 of a webhook and answers its events, one by one: messages and changes. `{signature, body}` → `{object, events}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in the Instagram API's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`instagram`, provider `instagram`:

- `accessToken`: An access token with instagram_content_publish (Facebook Login) or instagram_business_content_publish (Instagram Login) (secret).
- `apiBase`: Optional. Default https://graph.facebook.com/v27.0; with Instagram Login, https://graph.instagram.com/v27.0. The tests point it at the fake.

```bash
blokctl connection add instagram --name instagram --field accessToken=<accessToken>
```

## Publishing is two steps

`create-media` makes a container and Meta fetches the file; `publish-media` publishes it once `get-media-status` answers
`FINISHED`. An image is ready at once; for a video put a `wait` between them and check the status again. A container never
published expires in 24 hours, so a repeated `create-media` shows nobody anything. An account publishes at most 100 posts
in 24 hours.

## Writing twice

the Instagram API takes no idempotency key. So `publish-media` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_posted"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "createMedia", "node": "instagram/create-media@1", "inputs": { "accountId": "9001", "imageUrl": "https://example.com/a.jpg", "caption": "Hi" }, "connect": { "instagram": "instagram" } }
```

```json
{ "name": "getMediaStatus", "node": "instagram/get-media-status@1", "inputs": { "containerId": "c1" }, "connect": { "instagram": "instagram" } }
```

```json
{ "name": "publishMedia", "node": "instagram/publish-media@1", "inputs": { "accountId": "9001", "containerId": "c1" }, "connect": { "instagram": "instagram" } }
```

```json
{ "name": "listMedia", "node": "instagram/list-media@1", "inputs": { "accountId": "9001" }, "connect": { "instagram": "instagram" } }
```

## Use it

`examples/instagram-create-media.json` is ejected as `workflows/v1/instagram-create-media/instagram-create-media.json`: `POST /instagram/create-media` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.facebook.com/docs/instagram-platform/content-publishing) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## More steps

A webhook needs two routes at one address: `GET` runs `confirm-webhook` with `{"query": "${request.query}"}` and answers its output, and
`POST` runs `verify-webhook`.

`list-comments` and `reply-comment` need `instagram_manage_comments`, `send-message` needs `instagram_manage_messages` (with Instagram
Login, the same names with `instagram_business_`).

Connection fields added in this version:

- `appSecret`: Optional. The Meta app's secret (secret), for verify-webhook.
- `verifyToken`: Optional. The words you typed as the webhook's verify token (secret), for confirm-webhook.

```json
{ "name": "listComments", "node": "instagram/list-comments@1", "inputs": { "mediaId": "m1" }, "connect": { "instagram": "instagram" } }
```

```json
{ "name": "replyComment", "node": "instagram/reply-comment@1", "inputs": { "commentId": "c1", "text": "Thanks!" }, "connect": { "instagram": "instagram" } }
```

```json
{ "name": "sendMessage", "node": "instagram/send-message@1", "inputs": { "commentId": "c1", "text": "Hi" }, "connect": { "instagram": "instagram" } }
```

```json
{ "name": "confirmWebhook", "node": "instagram/confirm-webhook@1", "inputs": { "query": "${request.query}" }, "connect": { "instagram": "instagram" } }
```

```json
{ "name": "verifyWebhook", "node": "instagram/verify-webhook@1", "inputs": { "signature": "${request.headers.x-hub-signature-256}", "body": "${request.rawBody}" }, "connect": { "instagram": "instagram" } }
```

## Signing in

`blokctl connection connect instagram --connector instagram` signs a professional account in with Instagram Login, with no
Facebook Page. The step names the account like any connection. The token lasts 60 days and BLOK renews it at half of that;
an account no step uses for 60 days, in an app without `serve --workers`, has to be connected again. It needs a BLOK newer
than beta.41.

1. In your Meta app, under Instagram > API setup with Instagram login > Business login settings, copy the Instagram app id
   and secret (not the Meta app's) to `clientId` and `clientSecret` of the connection `instagram-app`.
2. Register `https://<your app>/.well-known/blok/oauth/callback` there, and connect through the published app: add
   `--url https://<your app>` and `--db`.
3. People with no role in the app can sign in only after Meta's App Review of its permissions.

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`) and sets `apiBase` to
`https://graph.instagram.com/v27.0`. What Meta does not send, `appSecret` and `verifyToken`, stays in an ordinary
connection with the account's name. The Nodes' `accountId` is the `user_id` that
`GET https://graph.instagram.com/v27.0/me?fields=user_id,username` answers.

With Facebook Login instead, paste the token of the Page the account is linked to with `blokctl connection add`. It has no
end date ([how to get one](https://developers.facebook.com/docs/facebook-login/guides/access-tokens/get-long-lived)).

## Changelog

- 0.3.0: `blokctl connection connect` signs in with Meta, and BLOK keeps the token (Plane CAT-108).
- 0.2.1: how to get a token that does not end, and `auth` in `connector.json` (Plane CAT-105).
- 0.2.0: `instagram/list-comments@1`, `instagram/reply-comment@1`, `instagram/send-message@1`, `instagram/confirm-webhook@1` and `instagram/verify-webhook@1`.
- 0.1.0: first release.
