# freshsales

Keep Freshsales contacts up to date, open deals and search the CRM.

| Node | What it does | Effects |
|---|---|---|
| `freshsales/upsert-contact@1` | Creates a contact, or updates the one with the same address. `{email, firstName?, lastName?, phone?, jobTitle?, customFields?}` → `{contact}` | `freshsales.write` |
| `freshsales/create-deal@1` | Opens a deal. `{name, amount, contactIds?, accountId?, stageId?, ownerId?, expectedClose?, customFields?}` → `{status, id?}` | `freshsales.write` |
| `freshsales/find-contact@1` | Finds the contacts with an address. `{email}` → `{contacts}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Freshsales's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`freshsales`, provider `freshsales`:

- `domain`: The account's domain: acme.myfreshworks.com.
- `apiKey`: The API key (secret): Settings, API Settings.
- `apiBase`: Optional. Default https://<domain>.myfreshworks.com/crm/sales/api; the tests point it at the fake.

```bash
blokctl connection add freshsales --name freshsales --field domain=<domain> --field apiKey=<apiKey>
```

## Writing twice

Freshsales takes no idempotency key. So `create-deal` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "upsertContact", "node": "freshsales/upsert-contact@1", "inputs": { "email": "ada@example.com", "firstName": "Ada" }, "connect": { "freshsales": "freshsales" } }
```

```json
{ "name": "createDeal", "node": "freshsales/create-deal@1", "inputs": { "name": "Site", "amount": 1000, "contactIds": [ 1 ] }, "connect": { "freshsales": "freshsales" } }
```

```json
{ "name": "findContact", "node": "freshsales/find-contact@1", "inputs": { "email": "ada@example.com" }, "connect": { "freshsales": "freshsales" } }
```

## Use it

`examples/freshsales-upsert-contact.json` is ejected as `workflows/v1/freshsales-upsert-contact/freshsales-upsert-contact.json`: `POST /freshsales/upsert-contact` for a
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
