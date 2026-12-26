# raindrop

Save bookmarks in Raindrop.io, search them and list the collections.

| Node | What it does | Effects |
|---|---|---|
| `raindrop/save-bookmark@1` | Saves a link. `{url, title?, excerpt?, note?, tags?, collectionId?, important?}` → `{status, bookmark?}` | `raindrop.write` |
| `raindrop/search-bookmarks@1` | Lists or searches bookmarks, a page at a time. `{collectionId?, search?, sort?, limit?, page?}` → `{bookmarks}` | none |
| `raindrop/list-collections@1` | Lists the main collections. `{}` → `{collections}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Raindrop.io's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`raindrop`, provider `raindrop`:

- `accessToken`: An access token (secret). The Test token of your own app does not expire; an OAuth one lasts two weeks.
- `apiBase`: Optional. Default https://api.raindrop.io/rest/v1; the tests point it at the fake.

```bash
blokctl connection add raindrop --name raindrop --field accessToken=<accessToken>
```

## Writing twice

Raindrop.io takes no idempotency key. So `save-bookmark` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "saveBookmark", "node": "raindrop/save-bookmark@1", "inputs": { "url": "https://example.com", "tags": [ "docs" ], "collectionId": 3 }, "connect": { "raindrop": "raindrop" } }
```

```json
{ "name": "searchBookmarks", "node": "raindrop/search-bookmarks@1", "inputs": { "search": "#docs" }, "connect": { "raindrop": "raindrop" } }
```

```json
{ "name": "listCollections", "node": "raindrop/list-collections@1", "inputs": {}, "connect": { "raindrop": "raindrop" } }
```

## Use it

`examples/raindrop-save-bookmark.json` is ejected as `workflows/v1/raindrop-save-bookmark/raindrop-save-bookmark.json`: `POST /raindrop/save-bookmark` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.raindrop.io) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add raindrop --name raindrop-app --field clientId=... --field clientSecret=...
blokctl connection connect raindrop --connector raindrop
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Raindrop.io has no scopes.

## Changelog

- 0.1.1: `blokctl connection connect` signs in and renews the token (Plane CAT-105).
- 0.1.0: first release.
