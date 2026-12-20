# zenvia

Sends SMS and approved WhatsApp templates through [Zenvia](https://zenvia.com) API v2
(`POST /v2/channels/sms|whatsapp/messages`, `X-API-TOKEN` header).

| Node | Implements | What it does | Effects |
|---|---|---|---|
| `zenvia/send-sms@1` | `sms/send@1` | `{to (E.164), text, sender}` → `{status: "sent", provider: "zenvia", to, id, timestamp}` | `zenvia.send` |
| `zenvia/send-whatsapp@1` | — | `{to, sender, templateId, fields?}` → the same output | `zenvia.send` |

Errors (both): `invalid_input` (a number not in E.164, no `sender`, a 400/422), `unauthorized` (no token, 401),
`forbidden` (403), `not_found` (404: an unknown template), `conflict` (409), `provider_rejected` (another 4xx),
`rate_limited` (429), `upstream_unavailable` (5xx, a dropped or refused connection), `timeout` (no answer in 10 s).
`rate_limited` and `upstream_unavailable` are retryable; `timeout` is not.

Zenvia wants the numbers as digits alone (`5511999990000`): the nodes take E.164 and drop the `+`. `sender` is the
account's SMS sender id (keyword) or WhatsApp number; Zenvia requires it, so `send-sms` refuses a call without one
(`invalid_input`) even though `sms/send@1` makes it optional.

## Connection

`zenvia`, provider `zenvia`:

- `token`: the API token from Zenvia's console. It travels only in the `X-API-TOKEN` header and never in an error.
- `apiBase` (optional): default `https://api.zenvia.com/v2`; the tests point it at the fake.

```bash
blokctl connection add zenvia --name zenvia --field token=<api token>
```

## Sending twice

Zenvia takes no idempotency key. So a node sends only when `ctx.stepStarts` is 1 (or null outside a run). A step
that has started before sends nothing and answers `{"status": "maybe_sent", "provider": "zenvia", "to", "id": "<step key>"}` (Zenvia gave no message id): the workflow
decides whether a possible duplicate is worth a second send. `upstream_unavailable` and `timeout` also say the message
may have been sent.

## Use it

`examples/zenvia-send-sms.json` and `examples/zenvia-send-whatsapp.json`: `POST /zenvia/sms` and `/zenvia/whatsapp`
for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` answers both channels like Zenvia: 200 with `{id, from, to, direction, channel, contents, timestamp}`,
or `{code, message, details?}`: a wrong token 401, a malformed number 400 `VALIDATION_ERROR`, template
`00000000-0000-0000-0000-000000000404` 404. A test scripts 403, 429, 5xx or a dropped connection.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its apiBase and token
```

## Example step

From `examples/zenvia-send-sms.json`:

```json
{
  "name": "sms",
  "node": "zenvia/send-sms@1",
  "inputs": {
    "to": "${request.body.to}",
    "text": "${request.body.text}",
    "sender": "${request.body.sender}"
  },
  "connect": {
    "zenvia": "zenvia"
  }
}
```

## Changelog

- 0.1.0 (2026-12-20): first version, with `zenvia/send-sms@1`, `zenvia/send-whatsapp@1` (Plane CAT-20).
