# copper

Find and add people in Copper, and save leads without repeating them.

| Node | What it does | Effects |
|---|---|---|
| `copper/search-people@1` | Lists people, by e-mail, phone, name or tag. `{emails?, phone?, name?, tags?, limit?, page?}` → `{people, total}` | none |
| `copper/create-person@1` | Adds a person. `{name, email?, phone?, title?, companyId?, details?, tags?, customFields?}` → `{status, person?}` | `copper.write` |
| `copper/upsert-lead@1` | Saves a lead: the one with that e-mail is updated, else a new one is made. `{email, name, companyName?, phone?, details?, tags?, monetaryValue?}` → `{id, name}` | `copper.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Copper's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`copper`, provider `copper`:

- `apiKey`: An API key (secret): Settings, Integrations, API Keys.
- `email`: The e-mail of the user the key belongs to.
- `apiBase`: Optional. Default https://api.copper.com/developer_api/v1; the tests point it at the fake.

```bash
blokctl connection add copper --name copper --field apiKey=<apiKey> --field email=<email>
```

## Writing twice

Copper takes no idempotency key. So `create-person` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "searchPeople", "node": "copper/search-people@1", "inputs": { "emails": [ "ada@example.com" ] }, "connect": { "copper": "copper" } }
```

```json
{ "name": "createPerson", "node": "copper/create-person@1", "inputs": { "name": "Ada Lovelace", "email": "ada@example.com" }, "connect": { "copper": "copper" } }
```

```json
{ "name": "upsertLead", "node": "copper/upsert-lead@1", "inputs": { "email": "ada@example.com", "name": "Ada" }, "connect": { "copper": "copper" } }
```

## Use it

`examples/copper-search-people.json` is ejected as `workflows/v1/copper-search-people/copper-search-people.json`: `POST /copper/search-people` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.copper.com) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
