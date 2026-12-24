# highlevel

Upsert HighLevel (GoHighLevel) contacts and opportunities and send messages through the HighLevel API v4.

| Node | What it does | Effects |
|---|---|---|
| `highlevel/upsert-contact@1` | Creates a contact, or updates the one with the same email or phone (by the location's duplicate setting). `{email?, phone?, firstName?, lastName?, companyName?, source?, tags?, customFields?}` → `{id, created}` | `highlevel.write` |
| `highlevel/upsert-opportunity@1` | Creates an opportunity for a contact in a pipeline, or updates the one the contact already has there. `{pipelineId, contactId, name?, stageId?, status?, value?}` → `{id, created}` | `highlevel.write` |
| `highlevel/send-message@1` | Sends a contact an SMS, a WhatsApp, an Instagram, a Facebook or an e-mail message. `{contactId, channel, text?, subject?, html?, attachments?}` → `{status, messageId?, conversationId?}` | `highlevel.send` |

Errors are the catalog's common codes (STANDARD.md), the message in HighLevel's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`highlevel`, provider `highlevel`:

- `token`: A sub-account OAuth access token or a Private Integration Token (secret).
- `locationId`: The sub-account's (location's) id.
- `apiBase`: Optional. Default https://services.leadconnectorhq.com; the tests point it at the fake.

```bash
blokctl connection add highlevel --name highlevel --field token=<token> --field locationId=<locationId>
```

## Writing twice

HighLevel takes no idempotency key. So `send-message` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "upsertContact", "node": "highlevel/upsert-contact@1", "inputs": { "email": "ada@example.com", "firstName": "Ada", "customFields": [ { "id": "f1", "value": "gold" } ] }, "connect": { "highlevel": "highlevel" } }
```

```json
{ "name": "upsertOpportunity", "node": "highlevel/upsert-opportunity@1", "inputs": { "pipelineId": "p1", "contactId": "seD4", "name": "Site", "status": "open", "value": 500 }, "connect": { "highlevel": "highlevel" } }
```

```json
{ "name": "sendMessage", "node": "highlevel/send-message@1", "inputs": { "contactId": "seD4", "channel": "WhatsApp", "text": "Oi" }, "connect": { "highlevel": "highlevel" } }
```

## Use it

`examples/highlevel-upsert-contact.json` is ejected as `workflows/v1/highlevel-upsert-contact/highlevel-upsert-contact.json`: `POST /highlevel/upsert-contact` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://marketplace.gohighlevel.com/docs/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
