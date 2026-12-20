# deepl

Translates texts with DeepL.

| Node | What it does | Effects |
|---|---|---|
| `deepl/translate@1` | `POST /v2/translate`: `{text: [..1-50], targetLang, sourceLang?, formality?, tagHandling?, context?}` → `{translations: [{text, detectedSourceLang}]}`, in the order of `text` | `deepl.read` |

Errors (common codes): `invalid_input` (refused before sending: no text, over 50, a bad language code, over DeepL's
128 KiB per request; DeepL's 400, 413 and other 4xx), `unauthorized` (403 or 401: a wrong key, or a Free key sent to
the Pro host), `quota_exceeded` (456: the plan's characters for this billing period are used up; it does not come
back by itself), `rate_limited` (429, and 529 when DeepL is overloaded, with `Retry-After`), `upstream_unavailable`
(5xx, no answer, a dropped connection), `timeout` (no answer in 15 s). `rate_limited`, `upstream_unavailable` and
`timeout` are retryable.

## Free or Pro

DeepL's Free and Pro APIs live on different hosts and a key works only on its own. A Free key ends in `:fx`, so the
node calls `https://api-free.deepl.com` for it and `https://api.deepl.com` for any other key. `apiBase` overrides
both (a proxy, or the fake).

## Connection

`deepl`, provider `deepl`:

- `authKey`: the DeepL API key. It travels only in the `Authorization: DeepL-Auth-Key` header (DeepL stopped taking
  it in the body or query) and never appears in an error.
- `apiBase` (optional): see above.

```bash
blokctl connection add deepl --name deepl --field authKey=<key>
```

## Calling twice

A translation changes nothing at DeepL, so the effect is `deepl.read` and a retry is safe, `timeout` included. Each
call does count its characters against the plan: a retried step is billed again. Store translations you reuse.

## Use it

`examples/deepl-translate.json` is ejected as `workflows/v1/deepl-translate/deepl-translate.json`: `POST /translate`
for a signed-in caller translates `text` into PT-BR. Rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is `POST /v2/translate` on `kit/fake-http.ts`: a wrong key answers 403 `Authorization failure`, no
text 400, target `XX` 400 `Value for 'target_lang' not supported.`; it translates `hello` into `[PT-BR] hello` and
detects PT for text with Portuguese letters, else EN. A test scripts 413, 429, 456, 529, 5xx or a dropped connection.
`translate.test.json` holds the cases `blokctl test` runs without the network.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "translated",
    "node": "deepl/translate@1",
    "inputs": {
      "text": [
        "${request.body.text}"
      ],
      "targetLang": "PT-BR",
      "formality": "prefer_less"
    },
    "connect": {
      "deepl": "deepl"
    }
  }
]
```

## Changelog

### 0.1.0 - 2026-12-20

- First version: `deepl/translate@1` (POST /v2/translate; Free or Pro host by the key's :fx suffix; 456 is quota_exceeded).
