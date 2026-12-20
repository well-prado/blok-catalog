# vonage

Sends SMS through Vonage's (Nexmo) [SMS API](https://developer.vonage.com/en/api/sms):
`POST https://rest.nexmo.com/sms/json`, form-encoded, `api_key` and `api_secret` in the body.

| Node | Implements | What it does | Effects |
|---|---|---|---|
| `vonage/send-sms@1` | `sms/send@1` | `{to (E.164), text, sender}` → `{status: "sent", provider: "vonage", to, id, parts}` | `vonage.send` |

Vonage answers HTTP 200 for any send it could read, with a `status` per message part. Each documented status maps to
a common error code:

| Vonage status | Error |
|---|---|
| 1 Throttled, 10 Too Many Existing Binds | `rate_limited` (retryable) |
| 2, 3, 6, 12, 15, 22, 23 (missing/invalid parameters, message, sender, network, callback) | `invalid_input` |
| 4 Invalid Credentials, 14 Invalid Signature, 32 Signature And API Secret Disallowed | `unauthorized` |
| 5 Internal Error | `upstream_unavailable` (retryable) |
| 7 Number Barred, 33 Number De-activated, any other code | `provider_rejected` |
| 8 Partner Account Barred, 11 Not Enabled For HTTP, 29 Non-Whitelisted Destination | `forbidden` |
| 9 Partner Quota Violation (no credit) | `quota_exceeded` |

An HTTP failure maps by status (401 `unauthorized`, 403 `forbidden`, 429 `rate_limited`, other 4xx `invalid_input`,
5xx `upstream_unavailable`); no answer is `upstream_unavailable`, or `timeout` after 10 s (not retryable). A number
not in E.164 or no `sender` is `invalid_input` before anything is sent; no key or secret is `unauthorized`.

The node drops the `+` Vonage does not want, sends text outside ASCII as `type=unicode`, and sets `client-ref` to
`ctx.stepKey`, so delivery receipts name the step that sent them. A long text is split by Vonage: `id` is the first
part's `message-id` and `parts` counts them; if a later part fails, the error says which parts went out.

## Connection

`vonage`, provider `vonage`:

- `apiKey`, `apiSecret`: from the Vonage dashboard. The secret travels only in the request body and never in an error.
- `apiBase` (optional): default `https://rest.nexmo.com`; the tests point it at the fake.

```bash
blokctl connection add vonage --name vonage --field apiKey=<key> --field apiSecret=<secret>
```

## Sending twice

Vonage takes no idempotency key. The node sends only when `ctx.stepStarts` is 1 (or null outside a run). A step that
has started before sends nothing and answers `{"status": "maybe_sent", "provider": "vonage", "to", "id": "<step key>"}` (the client-ref its receipts carry).

## Use it

`examples/vonage-send-sms.json`: `POST /vonage/sms` for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` answers like Vonage: 200 with `message-count` and `messages[]`, a status per part (status 2 for a
missing parameter, 4 for a wrong key or secret, 7 for `+447700900007`, 9 for `+447700900009`), a text over 160
characters (70 for unicode) split in parts. A test scripts any other status, a 429, a 5xx or a dropped connection.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its apiBase, key and secret
```

## Example step

From `examples/vonage-send-sms.json`:

```json
{
  "name": "sms",
  "node": "vonage/send-sms@1",
  "inputs": {
    "to": "${request.body.to}",
    "text": "${request.body.text}",
    "sender": "${request.body.sender}"
  },
  "connect": {
    "vonage": "vonage"
  }
}
```

## Changelog

- 0.1.0 (2026-12-20): first version, with `vonage/send-sms@1` (Plane CAT-20).
