# msg91

Send template SMS and one-time codes with MSG91, and check the code a user typed.

| Node | What it does | Effects |
|---|---|---|
| `msg91/send-sms@1` | Sends an approved SMS template to one or many numbers. `{templateId, recipients, shortenLinks?}` → `{status, id?}` | `msg91.sms` |
| `msg91/send-otp@1` | Makes a one-time code and sends it by SMS; MSG91 keeps it for check-otp. `{templateId, to, digits?, expiresInMinutes?, variables?}` → `{status, id?}` | `msg91.sms` |
| `msg91/check-otp@1` | Checks the code a user typed. `{to, code}` → `{valid, reason}` | `msg91.otp` |

Errors are the catalog's common codes (STANDARD.md), the message in MSG91's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. MSG91 answers many refusals with HTTP 200 and `type: error`: they are `provider_rejected`, or `unauthorized` when the authkey is wrong.

## Connection

`msg91`, provider `msg91`:

- `authKey`: The authkey (secret).
- `apiBase`: Optional. Default https://control.msg91.com/api/v5; the tests point it at the fake.

```bash
blokctl connection add msg91 --name msg91 --field authKey=<authKey>
```

## Writing twice

MSG91 takes no idempotency key. So `send-sms`, `send-otp` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "sendSms", "node": "msg91/send-sms@1", "inputs": { "templateId": "t1", "recipients": [ { "to": "919999999999", "variables": { "VAR1": "Ada" } } ] }, "connect": { "msg91": "msg91" } }
```

```json
{ "name": "sendOtp", "node": "msg91/send-otp@1", "inputs": { "templateId": "t2", "to": "919999999999", "digits": 6 }, "connect": { "msg91": "msg91" } }
```

```json
{ "name": "checkOtp", "node": "msg91/check-otp@1", "inputs": { "to": "919999999999", "code": "123456" }, "connect": { "msg91": "msg91" } }
```

## Use it

`examples/msg91-send-sms.json` is ejected as `workflows/v1/msg91-send-sms/msg91-send-sms.json`: `POST /msg91/send-sms` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.msg91.com) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
