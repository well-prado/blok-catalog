# peekalink

Read a link's title, description, picture and type for a preview with Peekalink.

| Node | What it does | Effects |
|---|---|---|
| `peekalink/preview-link@1` | Reads what a link shows. `{url, language?}` → `{url, domain, type, title, description, imageUrl, language}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Peekalink's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`peekalink`, provider `peekalink`:

- `apiKey`: The API key (secret).
- `apiBase`: Optional. Default https://api.peekalink.io; the tests point it at the fake.

```bash
blokctl connection add peekalink --name peekalink --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "previewLink", "node": "peekalink/preview-link@1", "inputs": { "url": "https://acme.com" }, "connect": { "peekalink": "peekalink" } }
```

## Use it

`examples/peekalink-preview-link.json` is ejected as `workflows/v1/peekalink-preview-link/peekalink-preview-link.json`: `POST /peekalink/preview-link` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.peekalink.io) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
