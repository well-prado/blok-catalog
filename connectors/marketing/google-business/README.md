# google-business

Read and answer the reviews of a Google Business Profile, publish posts and list its locations.

| Node | What it does | Effects |
|---|---|---|
| `google-business/list-accounts@1` | Lists the accounts the token manages. `{cursor?}` → `{accounts, cursor}` | none |
| `google-business/list-locations@1` | Lists an account's locations, a page at a time. `{account, filter?, limit?, cursor?}` → `{locations, cursor}` | none |
| `google-business/list-reviews@1` | Lists a location's reviews, the last updated first. `{account, location, limit?, cursor?}` → `{reviews, average, total, cursor}` | none |
| `google-business/reply-review@1` | Answers a review, or replaces the answer it has. `{account, location, reviewId, text}` → `{repliedAt}` | `google.business` |
| `google-business/create-post@1` | Publishes an update on a location's profile. `{account, location, text, language?, imageUrl?, button?}` → `{status, id?, url?}` | `google.business` |

Errors are the catalog's common codes (STANDARD.md), the message in Google Business Profile's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`google`, provider `google`:

- `accessToken`: A Google OAuth 2.0 access token (secret) with business.manage. BLOK renews it for a connected account.
- `apiBase`: Optional. Default Google's three hosts for it; the tests point it at the fake.

```bash
blokctl connection add google --name google --field accessToken=<accessToken>
```

Google opens this API only to projects it has approved: ask for access in the Business Profile API form first, or every call answers
`rate_limited` with a quota of 0.

## Writing twice

Google Business Profile takes no idempotency key. So `create-post` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "listAccounts", "node": "google-business/list-accounts@1", "inputs": {}, "connect": { "google": "google" } }
```

```json
{ "name": "listLocations", "node": "google-business/list-locations@1", "inputs": { "account": "accounts/1" }, "connect": { "google": "google" } }
```

```json
{ "name": "listReviews", "node": "google-business/list-reviews@1", "inputs": { "account": "accounts/1", "location": "locations/2" }, "connect": { "google": "google" } }
```

```json
{ "name": "replyReview", "node": "google-business/reply-review@1", "inputs": { "account": "accounts/1", "location": "locations/2", "reviewId": "r1", "text": "Thank you!" }, "connect": { "google": "google" } }
```

```json
{ "name": "createPost", "node": "google-business/create-post@1", "inputs": { "account": "accounts/1", "location": "locations/2", "text": "Open on Sunday", "button": { "action": "LEARN_MORE", "url": "https://acme.com" } }, "connect": { "google": "google" } }
```

## Use it

`examples/google-business-list-accounts.json` is ejected as `workflows/v1/google-business-list-accounts/google-business-list-accounts.json`: `POST /google-business/list-accounts` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.google.com/my-business/reference/rest) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add google --name google-app --field clientId=... --field clientSecret=...
blokctl connection connect google --connector google-business
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Turn on this API in the Google Cloud project of the client. While the project's consent
screen is in Testing, Google ends the sign-in after seven days: publish it, or keep it Internal to your Workspace.

## Changelog

- 0.1.1: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.1.0: first release.
