# freshworks-crm

Add and find contacts, accounts and deals in Freshworks CRM (Freshsales), with notes and tasks on them.

| Node | What it does | Effects |
|---|---|---|
| `freshworks-crm/upsert-contact@1` | Creates a contact, or changes the one that has the same e-mail. Safe to repeat. `{email, firstName?, lastName?, mobile?, phone?, jobTitle?, accountId?, customFields?}` → `{contact, created}` | `freshworks.write` |
| `freshworks-crm/get-contact@1` | Reads a contact. `{contactId}` → `{contact}` | none |
| `freshworks-crm/search@1` | Finds contacts, accounts and deals by words in their name or e-mail. `{query, kinds?, limit?}` → `{results}` | none |
| `freshworks-crm/upsert-account@1` | Creates a company (a sales account), or changes the one with the same name. Safe to repeat. `{name, phone?, website?, address?, city?, country?, customFields?}` → `{accountId, name, created}` | `freshworks.write` |
| `freshworks-crm/create-deal@1` | Opens a deal, for an account and its people. `{name, amount?, accountId?, stageId?, expectedClose?, customFields?, contactIds?}` → `{status, deal?}` | `freshworks.write` |
| `freshworks-crm/update-deal@1` | Changes a deal: its stage, amount, date or fields. What you leave out stays. `{dealId, name?, amount?, accountId?, stageId?, expectedClose?, customFields?}` → `{deal}` | `freshworks.write` |
| `freshworks-crm/get-deal@1` | Reads a deal. `{dealId}` → `{deal}` | none |
| `freshworks-crm/create-note@1` | Writes a note on a contact, a deal or an account. `{text, contactId?, dealId?, accountId?}` → `{status, noteId?}` | `freshworks.write` |
| `freshworks-crm/create-task@1` | Gives somebody a task about a contact, a deal or an account. `{title, dueAt, ownerId, text?, contactId?, dealId?, accountId?}` → `{status, taskId?}` | `freshworks.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Freshworks CRM's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`freshworks-crm`, provider `freshworks-crm`:

- `url`: The bundle alias, with https://: https://example.myfreshworks.com/crm/sales (Profile Settings > API Settings).
- `apiKey`: The API key on the same page (secret). It sees what its user sees.

```bash
blokctl connection add freshworks-crm --name freshworks-crm --field url=<url> --field apiKey=<apiKey>
```

## Writing twice

Freshworks CRM takes no idempotency key. So `create-deal`, `create-note`, `create-task` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "upsertContact", "node": "freshworks-crm/upsert-contact@1", "inputs": { "email": "jane@example.com", "firstName": "Jane", "accountId": "3", "customFields": { "cf_plan": "pro" } }, "connect": { "freshworks-crm": "freshworks-crm" } }
```

```json
{ "name": "getContact", "node": "freshworks-crm/get-contact@1", "inputs": { "contactId": "16000000001" }, "connect": { "freshworks-crm": "freshworks-crm" } }
```

```json
{ "name": "search", "node": "freshworks-crm/search@1", "inputs": { "query": "jane", "kinds": [ "contact" ] }, "connect": { "freshworks-crm": "freshworks-crm" } }
```

```json
{ "name": "upsertAccount", "node": "freshworks-crm/upsert-account@1", "inputs": { "name": "Acme", "city": "Recife" }, "connect": { "freshworks-crm": "freshworks-crm" } }
```

```json
{ "name": "createDeal", "node": "freshworks-crm/create-deal@1", "inputs": { "name": "Renewal", "amount": 23456, "accountId": "3", "contactIds": [ "1" ] }, "connect": { "freshworks-crm": "freshworks-crm" } }
```

```json
{ "name": "updateDeal", "node": "freshworks-crm/update-deal@1", "inputs": { "dealId": "7", "stageId": "4" }, "connect": { "freshworks-crm": "freshworks-crm" } }
```

```json
{ "name": "getDeal", "node": "freshworks-crm/get-deal@1", "inputs": { "dealId": "7" }, "connect": { "freshworks-crm": "freshworks-crm" } }
```

```json
{ "name": "createNote", "node": "freshworks-crm/create-note@1", "inputs": { "text": "Called", "dealId": "7" }, "connect": { "freshworks-crm": "freshworks-crm" } }
```

```json
{ "name": "createTask", "node": "freshworks-crm/create-task@1", "inputs": { "title": "Call", "dueAt": "2026-02-01T12:00:00Z", "ownerId": "1", "contactId": "1" }, "connect": { "freshworks-crm": "freshworks-crm" } }
```

## Use it

`examples/freshworks-crm-upsert-contact.json` is ejected as `workflows/v1/freshworks-crm-upsert-contact/freshworks-crm-upsert-contact.json`: `POST /freshworks-crm/upsert-contact` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.freshworks.com/crm/api/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
