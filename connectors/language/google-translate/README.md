# google-translate

Translate texts and detect their language with Google Cloud Translation (Basic, v2).

| Node | What it does | Effects |
|---|---|---|
| `google-translate/translate@1` | Translates up to 128 texts at once. `{texts, to, from?, html?}` → `{translations}` | none |
| `google-translate/detect@1` | Detects each text's language. `{texts}` → `{languages}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Google Cloud Translation's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. A 403 whose reason is a rate limit is `rate_limited`, a spent daily quota `quota_exceeded`.

## Connection

`google`, provider `google`:

- `apiKey`: A Google Cloud API key allowed to use Cloud Translation (secret).
- `apiBase`: Optional. Default https://translation.googleapis.com; the tests point it at the fake.

```bash
blokctl connection add google --name google --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "translate", "node": "google-translate/translate@1", "inputs": { "texts": [ "Good morning" ], "to": "pt" }, "connect": { "google": "google" } }
```

```json
{ "name": "detect", "node": "google-translate/detect@1", "inputs": { "texts": [ "Bom dia" ] }, "connect": { "google": "google" } }
```

## Use it

`examples/google-translate-translate.json` is ejected as `workflows/v1/google-translate-translate/google-translate-translate.json`: `POST /google-translate/translate` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.cloud.google.com/translate/docs/reference/rest/v2/translate) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.2 (Plane CAT-104): a wrong key is `unauthorized`, not `invalid_input` (the service answers it with a 400).
- 0.1.0: first release.
