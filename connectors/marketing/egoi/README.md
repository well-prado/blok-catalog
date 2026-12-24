# egoi

Add contacts to E-goi lists, change them, find them and tag them.

| Node | What it does | Effects |
|---|---|---|
| `egoi/add-contact@1` | Adds a contact to a list; one the list already has is a conflict. `{listId, email?, firstName?, lastName?, cellphone?, language?, birthDate?, fields?, status?}` → `{id}` | `egoi.write` |
| `egoi/update-contact@1` | Changes a contact; what is left out stays. `{listId, id, email?, firstName?, lastName?, cellphone?, language?, birthDate?, fields?}` → `{id}` | `egoi.write` |
| `egoi/find-contact@1` | Finds a contact in every list by address or phone. `{value, by?}` → `{found}` | none |
| `egoi/tag-contacts@1` | Puts a tag on contacts of a list, or takes it off. `{listId, tagId, contactIds, remove?}` → `{accepted}` | `egoi.write` |

Errors are the catalog's common codes (STANDARD.md), the message in E-goi's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`egoi`, provider `egoi`:

- `apiKey`: The API key (secret).
- `apiBase`: Optional. Default https://api.egoiapp.com; the tests point it at the fake.

```bash
blokctl connection add egoi --name egoi --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "addContact", "node": "egoi/add-contact@1", "inputs": { "listId": 1, "email": "ada@example.com", "firstName": "Ada", "fields": [ { "id": 3, "value": "pro" } ] }, "connect": { "egoi": "egoi" } }
```

```json
{ "name": "updateContact", "node": "egoi/update-contact@1", "inputs": { "listId": 1, "id": "abc123", "firstName": "Ada" }, "connect": { "egoi": "egoi" } }
```

```json
{ "name": "findContact", "node": "egoi/find-contact@1", "inputs": { "value": "ada@example.com" }, "connect": { "egoi": "egoi" } }
```

```json
{ "name": "tagContacts", "node": "egoi/tag-contacts@1", "inputs": { "listId": 1, "tagId": 9, "contactIds": [ "abc123" ] }, "connect": { "egoi": "egoi" } }
```

## Use it

`examples/egoi-add-contact.json` is ejected as `workflows/v1/egoi-add-contact/egoi-add-contact.json`: `POST /egoi/add-contact` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.e-goi.com/api/v3/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
