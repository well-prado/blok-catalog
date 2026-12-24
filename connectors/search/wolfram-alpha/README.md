# wolfram-alpha

Ask Wolfram|Alpha to compute or look something up: maths, units, science, facts.

| Node | What it does | Effects |
|---|---|---|
| `wolfram-alpha/ask@1` | Answers a question with a computed result, as text. `{question, maxChars?, units?, currency?}` → `{text}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Wolfram|Alpha's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. A question Wolfram|Alpha does not understand (501) is `invalid_input`, with what it suggests to ask instead.

## Connection

`wolfram`, provider `wolfram-alpha`:

- `appId`: An AppID for the LLM API (secret).
- `apiBase`: Optional. Default https://www.wolframalpha.com/api/v1; the tests point it at the fake.

```bash
blokctl connection add wolfram-alpha --name wolfram --field appId=<appId>
```

## Steps

```json
{ "name": "ask", "node": "wolfram-alpha/ask@1", "inputs": { "question": "2+2", "units": "metric" }, "connect": { "wolfram": "wolfram" } }
```

## Use it

`examples/wolfram-alpha-ask.json` is ejected as `workflows/v1/wolfram-alpha-ask/wolfram-alpha-ask.json`: `POST /wolfram-alpha/ask` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://products.wolframalpha.com/llm-api/documentation) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
