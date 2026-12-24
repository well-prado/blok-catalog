# activecampaign

Add and update ActiveCampaign contacts, tag them and put them on lists.

| Node | What it does | Effects |
|---|---|---|
| `activecampaign/upsert-contact@1` | Adds a contact, or updates the one with that address. `{email, firstName?, lastName?, phone?, fields?}` → `{id, email}` | `activecampaign.write` |
| `activecampaign/tag-contact@1` | Puts a tag on a contact; one it has already changes nothing. `{contactId, tagId}` → `{id}` | `activecampaign.write` |
| `activecampaign/set-list-status@1` | Subscribes a contact to a list, or unsubscribes it. `{contactId, listId, subscribed}` → `{updated}` | `activecampaign.write` |

Errors are the catalog's common codes (STANDARD.md), the message in ActiveCampaign's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`activecampaign`, provider `activecampaign`:

- `url`: The account's API address: https://acme.api-us1.com (Settings, Developer).
- `apiKey`: The key shown beside it (secret).

```bash
blokctl connection add activecampaign --name activecampaign --field url=<url> --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "upsertContact", "node": "activecampaign/upsert-contact@1", "inputs": { "email": "ada@example.com", "firstName": "Ada", "fields": [ { "id": "1", "value": "x" } ] }, "connect": { "activecampaign": "activecampaign" } }
```

```json
{ "name": "tagContact", "node": "activecampaign/tag-contact@1", "inputs": { "contactId": "7", "tagId": "3" }, "connect": { "activecampaign": "activecampaign" } }
```

```json
{ "name": "setListStatus", "node": "activecampaign/set-list-status@1", "inputs": { "contactId": "7", "listId": "2", "subscribed": true }, "connect": { "activecampaign": "activecampaign" } }
```

## Use it

`examples/activecampaign-upsert-contact.json` is ejected as `workflows/v1/activecampaign-upsert-contact/activecampaign-upsert-contact.json`: `POST /activecampaign/upsert-contact` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.activecampaign.com/reference) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
