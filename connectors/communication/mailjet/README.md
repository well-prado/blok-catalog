# mailjet

Send e-mail with Mailjet, as email/send@1, and add contacts to a list.

| Node | What it does | Effects |
|---|---|---|
| `mailjet/send-email@1` | Sends one e-mail. `{to, from, subject, html?, text?, replyTo?, cc?, bcc?, attachments?, headers?, tags?}` → `{status, id, provider}` | `email.send` |
| `mailjet/add-to-list@1` | Adds a contact to a list, creating it when it is new; repeating it changes nothing. `{listId, email, name?, properties?}` → `{contactId}` | `mailjet.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Mailjet's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`mailjet`, provider `mailjet`:

- `apiKey`: The public API key.
- `secretKey`: The private one (secret).
- `apiBase`: Optional. Default https://api.mailjet.com; the tests point it at the fake.

```bash
blokctl connection add mailjet --name mailjet --field apiKey=<apiKey> --field secretKey=<secretKey>
```

## Writing twice

Mailjet takes no idempotency key. So `send-email` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "sendEmail", "node": "mailjet/send-email@1", "inputs": { "to": [ "Ada <ada@example.com>" ], "from": "hello@example.com", "subject": "Hi", "text": "Hello" }, "connect": { "mailjet": "mailjet" } }
```

```json
{ "name": "addToList", "node": "mailjet/add-to-list@1", "inputs": { "listId": "9", "email": "ada@example.com" }, "connect": { "mailjet": "mailjet" } }
```

## Use it

`examples/mailjet-send-email.json` is ejected as `workflows/v1/mailjet-send-email/mailjet-send-email.json`: `POST /mailjet/send-email` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://dev.mailjet.com/email/guides/send-api-v31/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.2.0: `mailjet/send-email@1` takes `headers` and a file's `contentId`, to show it inside the html (CAT-92).
- 0.1.0: first release.
