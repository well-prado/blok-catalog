# bitly

Shorten links with Bitly and count their clicks.

| Node | What it does | Effects |
|---|---|---|
| `bitly/shorten@1` | Shortens a link; the same link again answers the same short one. `{url, domain?, groupId?}` → `{id, url}` | `bitly.write` |
| `bitly/count-clicks@1` | Counts a short link's clicks in the last days. `{id, days?}` → `{clicks}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Bitly's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`bitly`, provider `bitly`:

- `accessToken`: An access token (secret): Settings, API.
- `apiBase`: Optional. Default https://api-ssl.bitly.com/v4; the tests point it at the fake.

```bash
blokctl connection add bitly --name bitly --field accessToken=<accessToken>
```

## Steps

```json
{ "name": "shorten", "node": "bitly/shorten@1", "inputs": { "url": "https://example.com/a?b=1" }, "connect": { "bitly": "bitly" } }
```

```json
{ "name": "countClicks", "node": "bitly/count-clicks@1", "inputs": { "id": "https://bit.ly/abc", "days": 7 }, "connect": { "bitly": "bitly" } }
```

## Use it

`examples/bitly-shorten.json` is ejected as `workflows/v1/bitly-shorten/bitly-shorten.json`: `POST /bitly/shorten` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://dev.bitly.com/api-reference) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
