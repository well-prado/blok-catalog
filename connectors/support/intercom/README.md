# intercom

Starts Intercom conversations through the REST API, as a user or lead, so the message lands in the team inbox.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `intercom/create-conversation@1` | `POST /conversations`: `{from: {type: user \| contact \| lead, id}, body, createdAt?}` → `{status: "created", messageId, conversationId, createdAt}` or `{status: "maybe_created"}` | `invalid_input` (empty body, a 400/422), `unauthorized` (401), `forbidden` (403: plan or scope), `not_found` (404: no such contact), `conflict` (409), `rate_limited` (429, with when to retry), `upstream_unavailable` (5xx, no answer, a dropped connection), `timeout` | `intercom.send` |
| `intercom/find-contacts@1` | Finds contacts by email, phone, your own id, or a query. `{email?, phone?, externalId?, query?, limit?, cursor?}` → `{contacts, total, cursor}` | the common codes | none |
| `intercom/create-contact@1` | Creates a contact. Intercom refuses an email or external id a user already has: conflict. `{email?, externalId?, name?, phone?, lead?, customAttributes?}` → `{contactId, externalId, email, name, phone, role, customAttributes, createdAt, lastSeenAt}` | the common codes | `intercom.write` |
| `intercom/update-contact@1` | Changes a contact. Only what is given changes. `{contactId, email?, name?, phone?, ownerId?, unsubscribed?, customAttributes?}` → `{contactId, externalId, email, name, phone, role, customAttributes, createdAt, lastSeenAt}` | the common codes | `intercom.write` |
| `intercom/tag-contact@1` | Puts a tag on a contact, making the tag when it is new. `{contactId, tag}` → `{tagId}` | the common codes | `intercom.write` |
| `intercom/search-conversations@1` | Finds conversations by state, contact, who has them, or when they changed, the last changed first. `{state?, contactId?, adminId?, updatedAfter?, limit?, cursor?}` → `{conversations, total, cursor}` | the common codes | none |
| `intercom/reply-conversation@1` | Answers a conversation as a teammate, or leaves a note only the team sees. `{conversationId, adminId, body, note?, attachmentUrls?}` → `{status}` | the common codes | `intercom.send` |
| `intercom/close-conversation@1` | Closes a conversation, opens it again, or gives it to a teammate or team. `{conversationId, adminId, action, assigneeId?}` → `{state}` | the common codes | `intercom.write` |
| `intercom/verify-webhook@1` | Checks the X-Hub-Signature of a webhook and answers its event, parsed. `{signature, body}` → `{topic, event}` | the common codes | none |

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

## More steps

Connection fields added in this version:

- `clientSecret`: Optional. The app's client secret (secret), for verify-webhook.

```json
{ "name": "findContacts", "node": "intercom/find-contacts@1", "inputs": { "email": "ana@example.com" }, "connect": { "intercom": "intercom" } }
```

```json
{ "name": "createContact", "node": "intercom/create-contact@1", "inputs": { "email": "ana@example.com", "name": "Ana" }, "connect": { "intercom": "intercom" } }
```

```json
{ "name": "updateContact", "node": "intercom/update-contact@1", "inputs": { "contactId": "c1", "customAttributes": { "plan": "pro" } }, "connect": { "intercom": "intercom" } }
```

```json
{ "name": "tagContact", "node": "intercom/tag-contact@1", "inputs": { "contactId": "c1", "tag": "vip" }, "connect": { "intercom": "intercom" } }
```

```json
{ "name": "searchConversations", "node": "intercom/search-conversations@1", "inputs": { "state": "open" }, "connect": { "intercom": "intercom" } }
```

```json
{ "name": "replyConversation", "node": "intercom/reply-conversation@1", "inputs": { "conversationId": "9", "adminId": "7", "body": "Hi" }, "connect": { "intercom": "intercom" } }
```

```json
{ "name": "closeConversation", "node": "intercom/close-conversation@1", "inputs": { "conversationId": "9", "adminId": "7", "action": "close" }, "connect": { "intercom": "intercom" } }
```

```json
{ "name": "verifyWebhook", "node": "intercom/verify-webhook@1", "inputs": { "signature": "${request.headers.x-hub-signature}", "body": "${request.rawBody}" }, "connect": { "intercom": "intercom" } }
```

## Changelog

### 0.2.0 - 2026-12-24

- `intercom/find-contacts@1`, `intercom/create-contact@1`, `intercom/update-contact@1`, `intercom/tag-contact@1`, `intercom/search-conversations@1`, `intercom/reply-conversation@1`, `intercom/close-conversation@1` and `intercom/verify-webhook@1`.

### 0.1.0 - 2026-12-20

- `intercom/create-conversation@1`: starts a conversation as a user or lead; sends only on a step's first start.
