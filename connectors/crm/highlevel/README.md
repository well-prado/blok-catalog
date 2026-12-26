# highlevel

Upsert HighLevel (GoHighLevel) contacts and opportunities and send messages through the HighLevel API v4.

| Node | What it does | Effects |
|---|---|---|
| `highlevel/upsert-contact@1` | Creates a contact, or updates the one with the same email or phone (by the location's duplicate setting). `{email?, phone?, firstName?, lastName?, companyName?, source?, tags?, customFields?}` → `{id, created}` | `highlevel.write` |
| `highlevel/upsert-opportunity@1` | Creates an opportunity for a contact in a pipeline, or updates the one the contact already has there. `{pipelineId, contactId, name?, stageId?, status?, value?}` → `{id, created}` | `highlevel.write` |
| `highlevel/send-message@1` | Sends a contact an SMS, a WhatsApp, an Instagram, a Facebook or an e-mail message. `{contactId, channel, text?, subject?, html?, attachments?}` → `{status, messageId?, conversationId?}` | `highlevel.send` |
| `highlevel/get-contact@1` | Reads a contact. `{contactId}` → `{id, firstName, lastName, email, phone, companyName, source, tags, assignedTo, dateAdded, customFields}` | none |
| `highlevel/find-contacts@1` | Finds the location's contacts by any of their text, or by a tag. `{query?, tag?, page?, limit?}` → `{contacts, total}` | none |
| `highlevel/tag-contact@1` | Puts tags on a contact, or takes them off. The other tags stay. `{contactId, tags, remove?}` → `{tags}` | `highlevel.write` |
| `highlevel/add-note@1` | Writes a note on a contact. `{contactId, body, title?, userId?, pinned?}` → `{status, noteId?}` | `highlevel.write` |
| `highlevel/create-task@1` | Gives a teammate a task about a contact. `{contactId, title, dueAt, body?, assignedTo?}` → `{status, taskId?}` | `highlevel.write` |
| `highlevel/verify-webhook@1` | Checks the X-GHL-Signature of a webhook with HighLevel's public key and answers its event, parsed. `{signature, keyId, body}` → `{type, event}` | `http.read` |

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

## More steps

```json
{ "name": "getContact", "node": "highlevel/get-contact@1", "inputs": { "contactId": "c1" }, "connect": { "highlevel": "highlevel" } }
```

```json
{ "name": "findContacts", "node": "highlevel/find-contacts@1", "inputs": { "query": "ana" }, "connect": { "highlevel": "highlevel" } }
```

```json
{ "name": "tagContact", "node": "highlevel/tag-contact@1", "inputs": { "contactId": "c1", "tags": [ "vip" ] }, "connect": { "highlevel": "highlevel" } }
```

```json
{ "name": "addNote", "node": "highlevel/add-note@1", "inputs": { "contactId": "c1", "body": "Called" }, "connect": { "highlevel": "highlevel" } }
```

```json
{ "name": "createTask", "node": "highlevel/create-task@1", "inputs": { "contactId": "c1", "title": "Call", "dueAt": "2027-01-10T12:00:00Z" }, "connect": { "highlevel": "highlevel" } }
```

```json
{ "name": "verifyWebhook", "node": "highlevel/verify-webhook@1", "inputs": { "signature": "${request.headers.x-ghl-signature}", "keyId": "${request.headers.x-ghl-signature-kid}", "body": "${request.rawBody}" }, "connect": { "highlevel": "highlevel" } }
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add highlevel --name highlevel-app --field clientId=... --field clientSecret=...
blokctl connection connect highlevel --connector highlevel
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. `locationId` is the sub-account the person picked, and comes with the token. Add the same
scopes to the app in the Marketplace.

## Changelog

- 0.2.1: `blokctl connection connect` signs in and renews the token (Plane CAT-105).
- 0.2.0: `highlevel/get-contact@1`, `highlevel/find-contacts@1`, `highlevel/tag-contact@1`, `highlevel/add-note@1`, `highlevel/create-task@1` and `highlevel/verify-webhook@1` (the Ed25519 `X-GHL-Signature`, whose key HighLevel changed on December 21, 2026: the node asks for it by its id).
- 0.1.0: first release.
