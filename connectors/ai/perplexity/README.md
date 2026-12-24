# perplexity

Ask Perplexity a question and get an answer written from a live web search, with its sources, through the Agent API.

| Node | What it does | Effects |
|---|---|---|
| `perplexity/ask@1` | Answers a question from a web search, with the pages it found. `{question, instructions?, effort?, model?, maxTokens?, domains?, recency?, schema?}` → `{text, json?, complete, sources, model, usage}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Perplexity's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. `timeout`: no answer in 5 minutes. A run Perplexity itself marks as failed is `provider_rejected`.

## Connection

`perplexity`, provider `perplexity`:

- `apiKey`: The Perplexity API key (secret).
- `apiBase`: Optional. Default https://api.perplexity.ai; the tests point it at the fake.

```bash
blokctl connection add perplexity --name perplexity --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "ask", "node": "perplexity/ask@1", "inputs": { "question": "What is BLOK?", "recency": "week" }, "connect": { "perplexity": "perplexity" } }
```

## Use it

`examples/perplexity-ask.json` is ejected as `workflows/v1/perplexity-ask/perplexity-ask.json`: `POST /perplexity/ask` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.perplexity.ai) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
