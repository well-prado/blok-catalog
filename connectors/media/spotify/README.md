# spotify

Search Spotify, create playlists, fill them and read what an account played, through the Spotify Web API.

| Node | What it does | Effects |
|---|---|---|
| `spotify/search-tracks@1` | Searches tracks. `{query, market?, limit?, offset?}` → `{tracks, total}` | none |
| `spotify/create-playlist@1` | Creates a playlist in the token's account. `{name, description?, public?, collaborative?}` → `{status, id?, url?}` | `spotify.write` |
| `spotify/add-to-playlist@1` | Adds tracks or episodes to a playlist. `{playlistId, uris, position?}` → `{status, snapshotId?}` | `spotify.write` |
| `spotify/recently-played@1` | Lists the tracks the account played last. `{limit?, after?}` → `{plays}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Spotify's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`spotify`, provider `spotify`:

- `accessToken`: An OAuth 2.0 access token (secret); playlists need the user's playlist-modify scopes, the history user-read-recently-played. It lasts an hour; BLOK renews it for a connected account.
- `apiBase`: Optional. Default https://api.spotify.com/v1; the tests point it at the fake.

```bash
blokctl connection add spotify --name spotify --field accessToken=<accessToken>
```

## Writing twice

Spotify takes no idempotency key. So `create-playlist`, `add-to-playlist` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` or `{"status": "maybe_added"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "searchTracks", "node": "spotify/search-tracks@1", "inputs": { "query": "aquarela", "market": "BR" }, "connect": { "spotify": "spotify" } }
```

```json
{ "name": "createPlaylist", "node": "spotify/create-playlist@1", "inputs": { "name": "Focus" }, "connect": { "spotify": "spotify" } }
```

```json
{ "name": "addToPlaylist", "node": "spotify/add-to-playlist@1", "inputs": { "playlistId": "p1", "uris": [ "spotify:track:t1" ] }, "connect": { "spotify": "spotify" } }
```

```json
{ "name": "recentlyPlayed", "node": "spotify/recently-played@1", "inputs": { "limit": 1 }, "connect": { "spotify": "spotify" } }
```

## Use it

`examples/spotify-search-tracks.json` is ejected as `workflows/v1/spotify-search-tracks/spotify-search-tracks.json`: `POST /spotify/search-tracks` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.spotify.com/documentation/web-api) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add spotify --name spotify-app --field clientId=... --field clientSecret=...
blokctl connection connect spotify --connector spotify
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Spotify ends every sign-in after six months, renewed or not: the account then turns to
`reconnect`, and the person signs in again. Spotify refuses `localhost` as the address to come back to,
so on your computer BLOK uses `127.0.0.1` (BLOK 3.0.0-beta.43 on): register
`http://127.0.0.1:3000/.well-known/blok/oauth/callback` in the app, with the port of your `blokctl dev`.

## Changelog

- 0.1.3: the sign-in on your computer comes back to `127.0.0.1` by itself (Plane CAT-114).
- 0.1.2: `blokctl connection connect` signs in and renews the token (Plane CAT-105).
- 0.1.0: first release.
