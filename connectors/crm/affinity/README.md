# affinity

Find and add people in Affinity, write notes about them and put them in lists.

| Node | What it does | Effects |
|---|---|---|
| `affinity/search-people@1` | Finds people by name or e-mail, a page at a time. `{term, limit?, cursor?}` → `{people, cursor}` | none |
| `affinity/create-person@1` | Adds a person; an e-mail somebody already has is invalid_input. `{firstName, lastName, emails?, organizationIds?}` → `{status, person?}` | `affinity.write` |
| `affinity/create-note@1` | Writes a note about people, organizations or opportunities. `{content, html?, personIds?, organizationIds?, opportunityIds?}` → `{status, id?}` | `affinity.write` |
| `affinity/add-to-list@1` | Puts a person or an organization in a list. `{listId, entityId}` → `{status, entryId?}` | `affinity.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Affinity's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`affinity`, provider `affinity`:

- `apiKey`: An API key (secret): Settings, Manage Apps.
- `apiBase`: Optional. Default https://api.affinity.co; the tests point it at the fake.

```bash
blokctl connection add affinity --name affinity --field apiKey=<apiKey>
```

## Writing twice

Affinity takes no idempotency key. So `create-person`, `create-note`, `add-to-list` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "searchPeople", "node": "affinity/search-people@1", "inputs": { "term": "ada" }, "connect": { "affinity": "affinity" } }
```

```json
{ "name": "createPerson", "node": "affinity/create-person@1", "inputs": { "firstName": "Ada", "lastName": "Lovelace", "emails": [ "ada@example.com" ] }, "connect": { "affinity": "affinity" } }
```

```json
{ "name": "createNote", "node": "affinity/create-note@1", "inputs": { "content": "Lunch", "personIds": [ 38706 ] }, "connect": { "affinity": "affinity" } }
```

```json
{ "name": "addToList", "node": "affinity/add-to-list@1", "inputs": { "listId": "450", "entityId": 38706 }, "connect": { "affinity": "affinity" } }
```

## Use it

`examples/affinity-search-people.json` is ejected as `workflows/v1/affinity-search-people/affinity-search-people.json`: `POST /affinity/search-people` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://api-docs.affinity.co) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
