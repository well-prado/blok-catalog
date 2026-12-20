# intercom

Starts Intercom conversations through the REST API, as a user or lead, so the message lands in the team inbox.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `intercom/create-conversation@1` | `POST /conversations`: `{from: {type: user \| contact \| lead, id}, body, createdAt?}` → `{status: "created", messageId, conversationId, createdAt}` or `{status: "maybe_created"}` | `invalid_input` (empty body, a 400/422), `unauthorized` (401), `forbidden` (403: plan or scope), `not_found` (404: no such contact), `conflict` (409), `rate_limited` (429, with when to retry), `upstream_unavailable` (5xx, no answer, a dropped connection), `timeout` | `intercom.send` |

## Connection

`intercom`, provider `intercom`:

- `accessToken`: an access token of your Intercom app (Developer Hub), or an OAuth token. Sent as Bearer; never in an
  error message.
- `apiVersion` (optional): the `Intercom-Version` header, default `2.11`.
- `apiBase` (optional): `https://api.eu.intercom.io` or `https://api.au.intercom.io` for workspaces hosted there, or the
  fake. Default `https://api.intercom.io`.

```bash
blokctl connection add intercom --name intercom --field accessToken=<token>
```

## Sending twice

Intercom takes no idempotency key on `POST /conversations` and has no lookup by a key of ours. So the node sends only
when `ctx.stepStarts` is 1 (or null, outside a run). A step that has started before (a crash or timeout after it began)
sends nothing and answers `{"status": "maybe_created"}`: the workflow decides whether a possible duplicate is worth a
second message. `timeout` and `upstream_unavailable` also say the conversation may have been created, so `timeout` is
not retryable; `upstream_unavailable` is, and its retry answers `maybe_created` without sending.

## Use it

`examples/intercom-contact-us.json` is ejected as `workflows/v1/intercom-contact-us/intercom-contact-us.json`: `POST
/support/contact` for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is `POST /conversations` on `kit/fake-http.ts`: a wrong token answers 401, an unknown contact 404
`User Not Found`, a missing `Intercom-Version` or body 400, all as `error.list`. A test scripts 403, 409, 429, 5xx or a
dropped connection. `tests/cases.test.ts` runs each node's `<name>.test.json` too.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and token
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "open",
    "node": "intercom/create-conversation@1",
    "inputs": {
      "from": {
        "type": "user",
        "id": "${request.body.intercomContactId}"
      },
      "body": "${request.body.message}"
    },
    "connect": {
      "intercom": "intercom"
    }
  }
]
```

## Changelog

### 0.1.0 - 2026-12-20

- `intercom/create-conversation@1`: starts a conversation as a user or lead; sends only on a step's first start.
