# chatwoot

Customer support in Chatwoot, cloud or your own: contacts, conversations, messages, labels, who takes care of them, and its webhook.

| Node | What it does | Effects |
|---|---|---|
| `chatwoot/create-contact@1` | Creates a contact. `{name?, email?, phone?, identifier?, customAttributes?, inboxId?}` → `{status, contact?}` | `chatwoot.write` |
| `chatwoot/find-contacts@1` | Finds contacts by name, e-mail, phone or identifier. `{query, page?}` → `{contacts, total, more}` | none |
| `chatwoot/update-contact@1` | Changes the fields given of a contact. `{contactId, name?, email?, phone?, identifier?, customAttributes?}` → `{contact}` | `chatwoot.write` |
| `chatwoot/create-conversation@1` | Opens a conversation with a contact in an inbox. `{contactId, inboxId, message?, status?, assigneeId?, customAttributes?}` → `{status, conversationId?}` | `chatwoot.write`, `chatwoot.send` |
| `chatwoot/send-message@1` | Answers in a conversation, or leaves a note for the team. `{conversationId, text, private?, kind?}` → `{status, messageId?}` | `chatwoot.send` |
| `chatwoot/list-messages@1` | Reads the last 20 messages of a conversation, or those before one, oldest first. `{conversationId, before?}` → `{messages}` | none |
| `chatwoot/list-conversations@1` | Lists conversations, 25 a page, the ones with the newest activity first. `{status?, inboxId?, labels?, assignee?, query?, page?}` → `{conversations, total}` | none |
| `chatwoot/set-status@1` | Opens, resolves, snoozes or sets aside a conversation. `{conversationId, status, snoozedUntil?}` → `{status}` | `chatwoot.write` |
| `chatwoot/set-labels@1` | Sets a conversation's labels; the ones it had and are not in the list go. `{conversationId, labels}` → `{labels}` | `chatwoot.write` |
| `chatwoot/assign-conversation@1` | Gives a conversation to an agent or a team. `{conversationId, assigneeId?, teamId?}` → `{assigned}` | `chatwoot.write` |
| `chatwoot/verify-webhook@1` | Checks a Chatwoot webhook's signature and answers its event. `{signature, timestamp, body}` → `{event, conversationId, messageId, kind, private, text, senderName, data}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Chatwoot's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`chatwoot`, provider `chatwoot`:

- `url`: https://app.chatwoot.com, or your own server's address.
- `accessToken`: An access token (secret): Profile Settings, of an agent or a bot.
- `accountId`: The number after /accounts/ in Chatwoot's address.
- `webhookSecret`: The webhook's secret, for verify-webhook.

```bash
blokctl connection add chatwoot --name chatwoot --field url=<url> --field accessToken=<accessToken> --field accountId=<accountId>
```

A message an agent's token sends leaves through the conversation's channel (WhatsApp, e-mail, the site's chat): `private: true` keeps it as a note
for the team. Before you answer a webhook with a message, drop the events whose `kind` is not incoming, or the workflow answers itself.

## Writing twice

Chatwoot takes no idempotency key. So `create-contact`, `create-conversation`, `send-message` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` or `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createContact", "node": "chatwoot/create-contact@1", "inputs": { "name": "Ana", "email": "ana@example.com", "phone": "+5511999999999", "identifier": "u1", "customAttributes": { "plan": "pro" }, "inboxId": 1 }, "connect": { "chatwoot": "chatwoot" } }
```

```json
{ "name": "findContacts", "node": "chatwoot/find-contacts@1", "inputs": { "query": "ana@example.com" }, "connect": { "chatwoot": "chatwoot" } }
```

```json
{ "name": "updateContact", "node": "chatwoot/update-contact@1", "inputs": { "contactId": 1, "name": "Ana" }, "connect": { "chatwoot": "chatwoot" } }
```

```json
{ "name": "createConversation", "node": "chatwoot/create-conversation@1", "inputs": { "contactId": 1, "inboxId": 1, "message": "Olá" }, "connect": { "chatwoot": "chatwoot" } }
```

```json
{ "name": "sendMessage", "node": "chatwoot/send-message@1", "inputs": { "conversationId": 7, "text": "Olá", "private": true }, "connect": { "chatwoot": "chatwoot" } }
```

```json
{ "name": "listMessages", "node": "chatwoot/list-messages@1", "inputs": { "conversationId": 7, "before": 9 }, "connect": { "chatwoot": "chatwoot" } }
```

```json
{ "name": "listConversations", "node": "chatwoot/list-conversations@1", "inputs": { "status": "all", "labels": [ "vip" ], "page": 1 }, "connect": { "chatwoot": "chatwoot" } }
```

```json
{ "name": "setStatus", "node": "chatwoot/set-status@1", "inputs": { "conversationId": 7, "status": "resolved" }, "connect": { "chatwoot": "chatwoot" } }
```

```json
{ "name": "setLabels", "node": "chatwoot/set-labels@1", "inputs": { "conversationId": 7, "labels": [ "vip" ] }, "connect": { "chatwoot": "chatwoot" } }
```

```json
{ "name": "assignConversation", "node": "chatwoot/assign-conversation@1", "inputs": { "conversationId": 7, "assigneeId": 2 }, "connect": { "chatwoot": "chatwoot" } }
```

```json
{ "name": "verifyWebhook", "node": "chatwoot/verify-webhook@1", "inputs": { "signature": "${request.headers.x-chatwoot-signature}", "timestamp": "${request.headers.x-chatwoot-timestamp}", "body": "${request.rawBody}" }, "connect": { "chatwoot": "chatwoot" } }
```

## Use it

`examples/chatwoot-create-contact.json` is ejected as `workflows/v1/chatwoot-create-contact/chatwoot-create-contact.json`: `POST /chatwoot/create-contact` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.chatwoot.com/api-reference/introduction) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
