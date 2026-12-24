# bannerbear

Make images and PDFs from Bannerbear templates.

| Node | What it does | Effects |
|---|---|---|
| `bannerbear/create-image@1` | Starts an image from a template, with its layers changed. `{template, objects, metadata?}` → `{id, status, png, jpg, pdf, error}` | `bannerbear.render` |
| `bannerbear/get-image@1` | Reads an image: where its files are once completed. `{id}` → `{id, status, png, jpg, pdf, error}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Bannerbear's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. 402 is `quota_exceeded`.

## Connection

`bannerbear`, provider `bannerbear`:

- `apiKey`: The project's API key (secret).
- `apiBase`: Optional. Default https://api.bannerbear.com/v5; the tests point it at the fake.

```bash
blokctl connection add bannerbear --name bannerbear --field apiKey=<apiKey>
```

An image takes some seconds: `create-image` answers `pending` and `get-image` tells when it is `completed`. A repeated step makes
another image and spends its credit again; nobody else sees it.

## Steps

```json
{ "name": "createImage", "node": "bannerbear/create-image@1", "inputs": { "template": "t1", "objects": [ { "name": "title", "text": "Hello" } ] }, "connect": { "bannerbear": "bannerbear" } }
```

```json
{ "name": "getImage", "node": "bannerbear/get-image@1", "inputs": { "id": "i1" }, "connect": { "bannerbear": "bannerbear" } }
```

## Use it

`examples/bannerbear-create-image.json` is ejected as `workflows/v1/bannerbear-create-image/bannerbear-create-image.json`: `POST /bannerbear/create-image` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.bannerbear.com) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
