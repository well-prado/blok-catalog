# linkedin

Publish, delete and identify the author of LinkedIn posts, as a person or a company page, through the Posts API.

| Node | What it does | Effects |
|---|---|---|
| `linkedin/create-post@1` | Publishes a text post, with an article link if given, as a person or a company page. `{author, text, article?, visibility?}` → `{status, id?, url?}` | `linkedin.post` |
| `linkedin/delete-post@1` | Deletes a post by its URN. Deleting it again changes nothing. `{postId}` → `{id}` | `linkedin.post` |
| `linkedin/get-profile@1` | Answers who the access token belongs to, with the author URN create-post takes (needs the openid and profile scopes). `{}` → `{author, name, email}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in LinkedIn's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`linkedin`, provider `linkedin`:

- `accessToken`: An OAuth 2.0 access token with w_member_social (a person) or w_organization_social (a page) (secret).
- `version`: Optional. The LinkedIn-Version to pin (YYYYMM), default 202611; LinkedIn retires a version after about a year.
- `apiBase`: Optional. Default https://api.linkedin.com; the tests point it at the fake.

```bash
blokctl connection add linkedin --name linkedin --field accessToken=<accessToken>
```

## Writing twice

LinkedIn takes no idempotency key. So `create-post` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_posted"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "createPost", "node": "linkedin/create-post@1", "inputs": { "author": "urn:li:organization:5515715", "text": "BLOK 3 (beta) is out #blok" }, "connect": { "linkedin": "linkedin" } }
```

```json
{ "name": "deletePost", "node": "linkedin/delete-post@1", "inputs": { "postId": "urn:li:share:684" }, "connect": { "linkedin": "linkedin" } }
```

```json
{ "name": "getProfile", "node": "linkedin/get-profile@1", "inputs": {}, "connect": { "linkedin": "linkedin" } }
```

## Use it

`examples/linkedin-create-post.json` is ejected as `workflows/v1/linkedin-create-post/linkedin-create-post.json`: `POST /linkedin/create-post` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add linkedin --name linkedin-app --field clientId=... --field clientSecret=...
blokctl connection connect linkedin --connector linkedin
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. A token lasts 60 days. LinkedIn renews it alone only for its approved partners; for the
others the account turns to `reconnect` after that, and somebody signs in again. To post as a company page, add
`w_organization_social` in blok.json.

## Changelog

- 0.1.4: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.1.0: first release.
