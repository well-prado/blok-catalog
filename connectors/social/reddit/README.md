# reddit

Read and search Reddit posts and comments, publish posts and reply, through the Reddit Data API.

| Node | What it does | Effects |
|---|---|---|
| `reddit/list-posts@1` | Lists a subreddit's posts, a page at a time. `{subreddit, sort?, period?, limit?, after?}` → `{posts, after}` | none |
| `reddit/search-posts@1` | Searches posts on all of Reddit or in one subreddit. `{query, subreddit?, sort?, period?, limit?, after?}` → `{posts, after}` | none |
| `reddit/get-comments@1` | Reads a post's comments, replies included, flattened in reading order. `{postId, sort?, limit?, depth?}` → `{comments, more}` | none |
| `reddit/submit-post@1` | Publishes a post in a subreddit: a text or a link. `{subreddit, title, text?, url?, flairId?, nsfw?, spoiler?, sendReplies?}` → `{status, id?, url?}` | `reddit.post` |
| `reddit/comment@1` | Comments on a post, or replies to a comment. `{parentId, text}` → `{status, id?}` | `reddit.post` |

Errors are the catalog's common codes (STANDARD.md), the message in Reddit's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. Reddit's own refusals, sent with HTTP 200, are read too: `RATELIMIT` is `rate_limited`, a missing subreddit `not_found`, a link posted before `conflict`.

## Connection

`reddit`, provider `reddit`:

- `accessToken`: An OAuth 2.0 access token (secret) with the read scope, and submit to post or comment. It lasts an hour; BLOK renews it for a connected account.
- `userAgent`: What your app calls itself, unique and with its version, e.g. web:com.example.app:v1.2 (by /u/name). Reddit limits generic ones.
- `apiBase`: Optional. Default https://oauth.reddit.com; the tests point it at the fake.

```bash
blokctl connection add reddit --name reddit --field accessToken=<accessToken> --field userAgent=<userAgent>
```

## Access

Reddit approves each app before it may use the Data API, and its terms ask for an agreement when the use is commercial:
see the [Data API terms](https://redditinc.com/policies/data-api-terms). Then let BLOK sign in, or mint the token yourself
with a `POST` to `https://www.reddit.com/api/v1/access_token`, HTTP Basic with the app's id and secret:
`grant_type=client_credentials` to read, with no account behind it.

## Writing twice

Reddit takes no idempotency key. So `submit-post`, `comment` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "listPosts", "node": "reddit/list-posts@1", "inputs": { "subreddit": "test", "sort": "top", "period": "week" }, "connect": { "reddit": "reddit" } }
```

```json
{ "name": "searchPosts", "node": "reddit/search-posts@1", "inputs": { "query": "blok", "subreddit": "test" }, "connect": { "reddit": "reddit" } }
```

```json
{ "name": "getComments", "node": "reddit/get-comments@1", "inputs": { "postId": "t3_1", "sort": "top" }, "connect": { "reddit": "reddit" } }
```

```json
{ "name": "submitPost", "node": "reddit/submit-post@1", "inputs": { "subreddit": "test", "title": "Hello", "text": "First" }, "connect": { "reddit": "reddit" } }
```

```json
{ "name": "comment", "node": "reddit/comment@1", "inputs": { "parentId": "t3_1", "text": "Thanks" }, "connect": { "reddit": "reddit" } }
```

## Use it

`examples/reddit-list-posts.json` is ejected as `workflows/v1/reddit-list-posts/reddit-list-posts.json`: `POST /reddit/list-posts` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://www.reddit.com/dev/api) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make a "web app" at [reddit.com/prefs/apps](https://www.reddit.com/prefs/apps),
keep its id and secret in a connection, and connect:

```bash
blokctl connection add reddit --name reddit-app --field clientId=... --field clientSecret=...
blokctl connection add reddit --name reddit --field userAgent="web:com.example.app:v1.2 (by /u/name)"
blokctl connection connect reddit --connector reddit
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. `userAgent` stays in an ordinary connection with the account's name. Reddit lets a comment
through with any scope; BLOK asks for `submit`, so the person is told that the app writes in their name.

## Changelog

- 0.1.2: `blokctl connection connect` signs in and renews the token (Plane CAT-107).
- 0.1.0: first release.
