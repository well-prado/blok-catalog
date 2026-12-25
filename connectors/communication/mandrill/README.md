# mandrill

Send e-mail with Mailchimp Transactional (Mandrill), as email/send@1, or one of its templates.

| Node | What it does | Effects |
|---|---|---|
| `mandrill/send-email@1` | Sends one e-mail. `{to, from, subject, html?, text?, replyTo?, cc?, bcc?, attachments?, headers?, tags?}` → `{status, id, provider}` | `email.send` |
| `mandrill/send-template@1` | Sends a template to one person. `{template, to, from?, subject?, variables?, language?}` → `{status, id?}` | `email.send` |

Errors are the catalog's common codes (STANDARD.md), the message in Mailchimp Transactional's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. Mandrill answers most refusals with HTTP 500 and a name: the name picks the code. A recipient it rejects (a bounce, an unsubscribe) is `provider_rejected`.

## Connection

`mandrill`, provider `mandrill`:

- `apiKey`: The API key (secret).
- `apiBase`: Optional. Default https://mandrillapp.com/api/1.3; the tests point it at the fake.

```bash
blokctl connection add mandrill --name mandrill --field apiKey=<apiKey>
```

## Writing twice

Mailchimp Transactional takes no idempotency key. So `send-email`, `send-template` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "sendEmail", "node": "mandrill/send-email@1", "inputs": { "to": [ "Ada <ada@example.com>" ], "from": "hello@example.com", "subject": "Hi", "text": "Hello" }, "connect": { "mandrill": "mandrill" } }
```

```json
{ "name": "sendTemplate", "node": "mandrill/send-template@1", "inputs": { "template": "welcome", "to": "ada@example.com", "variables": { "NAME": "Ada" } }, "connect": { "mandrill": "mandrill" } }
```

## Use it

`examples/mandrill-send-email.json` is ejected as `workflows/v1/mandrill-send-email/mandrill-send-email.json`: `POST /mandrill/send-email` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://mailchimp.com/developer/transactional/api/messages/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.2.0: `mandrill/send-email@1` takes `headers` and a file's `contentId`, to show it inside the html (CAT-92).
- 0.1.0: first release.
