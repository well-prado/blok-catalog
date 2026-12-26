# help-scout

Open, answer and list Help Scout conversations.

| Node | What it does | Effects |
|---|---|---|
| `help-scout/create-conversation@1` | Opens a conversation with a customer's message. `{mailboxId, subject, email, text, firstName?, lastName?, type?, status?, tags?, assignTo?, autoReply?}` → `{status, id?}` | `helpscout.write` |
| `help-scout/reply@1` | Answers a conversation: the customer gets the e-mail, unless it is a draft. `{conversationId, text, customerId?, email?, draft?, status?, cc?, bcc?}` → `{status, id?}` | `helpscout.reply` |
| `help-scout/list-conversations@1` | Lists conversations, the newest first, a page at a time. `{mailboxId?, status?, tag?, modifiedSince?, query?, page?}` → `{conversations, total, pages}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Help Scout's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`helpscout`, provider `help-scout`:

- `appId`: The app's id: your profile, My apps.
- `appSecret`: Its secret (secret).
- `apiBase`: Optional. Default https://api.helpscout.net; the tests point it at the fake.

```bash
blokctl connection add help-scout --name helpscout --field appId=<appId> --field appSecret=<appSecret>
```

The app's credentials are exchanged for a token on each step; the nodes act as the user who made the app.

## Writing twice

Help Scout takes no idempotency key. So `create-conversation`, `reply` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` or `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createConversation", "node": "help-scout/create-conversation@1", "inputs": { "mailboxId": 85, "subject": "Help", "email": "ada@example.com", "text": "It broke", "tags": [ "vip" ] }, "connect": { "helpscout": "helpscout" } }
```

```json
{ "name": "reply", "node": "help-scout/reply@1", "inputs": { "conversationId": "123", "text": "Fixed", "customerId": 9, "status": "closed" }, "connect": { "helpscout": "helpscout" } }
```

```json
{ "name": "listConversations", "node": "help-scout/list-conversations@1", "inputs": { "mailboxId": 85, "status": "open" }, "connect": { "helpscout": "helpscout" } }
```

## Use it

`examples/help-scout-create-conversation.json` is ejected as `workflows/v1/help-scout-create-conversation/help-scout-create-conversation.json`: `POST /help-scout/create-conversation` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.helpscout.com/mailbox-api/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.1 (Plane CAT-104): a wrong key is `unauthorized`, not `invalid_input` (the service answers it with a 400).
- 0.1.0: first release.
