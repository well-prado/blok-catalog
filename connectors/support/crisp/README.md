# crisp

Sends messages into Crisp chat conversations through the REST API v1, with a plugin token.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `crisp/send-message@1` | `POST /v1/website/{websiteId}/conversation/{sessionId}/message`: `{websiteId, sessionId, text, type?: text \| note, from?: operator \| user, origin?, nickname?, avatar?}` → `{status: "sent", sessionId, fingerprint}` or `{status: "maybe_sent", sessionId}` | `invalid_input` (a bad id, empty text, a 400), `unauthorized` (401), `forbidden` (403: the token lacks the scope or tier), `not_found` (404: website or session), `quota_exceeded` (402: the plan), `rate_limited` (429), `upstream_unavailable` (5xx, no answer, a dropped connection), `timeout` | `crisp.send` |

## Connection

`crisp`, provider `crisp`:

- `identifier` and `key`: a plugin token from the Crisp Marketplace (production token, with the
  `website:conversation:messages` write scope), sent as Basic `identifier:key`. Never in an error message.
- `tier` (optional): the `X-Crisp-Tier` header, default `plugin`.
- `apiBase` (optional): the fake in tests. Default `https://api.crisp.chat`.

```bash
blokctl connection add crisp --name crisp --field identifier=<id> --field key=<key>
```

## Sending twice

Crisp takes no idempotency key on messages. So the node sends only when `ctx.stepStarts` is 1 (or null, outside a run).
A step that has started before (a crash or timeout after it began) sends nothing and answers
`{"status": "maybe_sent", "sessionId"}`: the workflow decides whether a possible duplicate is worth a second message.
`timeout` is not retryable for that reason; `upstream_unavailable` is, and its retry answers `maybe_sent`.

## Use it

`examples/crisp-reply.json` is ejected as `workflows/v1/crisp-reply/crisp-reply.json`: `POST /support/crisp/reply` for a
signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is the message endpoint on `kit/fake-http.ts`: a wrong token answers 401 `invalid_session`, another
tier 403 `not_allowed`, an unknown website or session 404, a bad payload 400 `invalid_data`. A test scripts 402, 429,
5xx or a dropped connection. `tests/cases.test.ts` runs each node's `<name>.test.json` too.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and plugin token
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "reply",
    "node": "crisp/send-message@1",
    "inputs": {
      "websiteId": "${request.body.websiteId}",
      "sessionId": "${request.body.sessionId}",
      "text": "${request.body.text}"
    },
    "connect": {
      "crisp": "crisp"
    }
  }
]
```

## Changelog

### 0.1.0 - 2026-12-20

- `crisp/send-message@1`: sends a text or a private note into a Crisp conversation; sends only on a step's first start.
