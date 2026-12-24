# apollo

Prospect with Apollo.io: find people and companies, get their e-mails and data, keep contacts and put them in sequences.

| Node | What it does | Effects |
|---|---|---|
| `apollo/search-people@1` | Finds people by role, place and company, without their e-mails: enrich-person gets those. `{titles?, seniorities?, keywords?, livesIn?, domains?, locations?, employees?, page?, limit?}` → `{people, total}` | none |
| `apollo/enrich-person@1` | Gets a person's e-mail, role and company. Spends credits when it finds something. `{id?, email?, linkedinUrl?, name?, domain?, company?, personalEmails?}` → `{person, confidence}` | `apollo.credits` |
| `apollo/search-companies@1` | Finds companies by place, size, name and subject. Spends a credit a page. `{name?, keywords?, domains?, locations?, employees?, page?, limit?}` → `{companies, total}` | `apollo.credits` |
| `apollo/enrich-company@1` | Gets a company's data by its domain. Spends a credit when it finds it. `{domain}` → `{company}` | `apollo.credits` |
| `apollo/save-contact@1` | Creates a contact, or updates the one Apollo finds by e-mail, or by name and company. A field given overwrites the old one. `{firstName?, lastName?, email?, title?, company?, website?, phone?, lists?, stageId?, customFields?}` → `{contactId}` | `apollo.write` |
| `apollo/update-contact@1` | Changes the fields given of a contact. lists replaces the ones it is in. `{contactId, firstName?, lastName?, email?, title?, company?, website?, phone?, lists?, stageId?, customFields?}` → `{contactId}` | `apollo.write` |
| `apollo/search-contacts@1` | Finds contacts your team already has. `{keywords?, stageIds?, page?, limit?}` → `{contacts, total}` | none |
| `apollo/list-sequences@1` | Lists the team's e-mail sequences. `{name?, page?, limit?}` → `{sequences, total}` | none |
| `apollo/add-to-sequence@1` | Puts contacts in a sequence, which writes to them from a mailbox. One already in it is skipped, not written to twice. `{sequenceId, contactIds, mailboxId, evenIfInOthers?}` → `{added, skipped}` | `apollo.sequence` |

Errors are the catalog's common codes (STANDARD.md), the message in Apollo's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`apollo`, provider `apollo`:

- `apiKey`: An API key (secret), from Settings > Integrations > API; the sequence nodes and search-contacts ask for a master key.
- `apiBase`: Optional. Default https://api.apollo.io/api/v1; the tests point it at the fake.

```bash
blokctl connection add apollo --name apollo --field apiKey=<apiKey>
```

Search and enrichment need an account made with a work e-mail. search-people is free and answers no e-mail; enrich-person gives it and spends
credits, as search-companies does by the page. These are data of people: have a lawful reason to write to them (LGPD, GDPR).

## Steps

```json
{ "name": "searchPeople", "node": "apollo/search-people@1", "inputs": { "titles": [ "cto" ], "domains": [ "loja.com" ], "employees": [ "1,10" ], "limit": 2 }, "connect": { "apollo": "apollo" } }
```

```json
{ "name": "enrichPerson", "node": "apollo/enrich-person@1", "inputs": { "name": "Ana Silva", "domain": "loja.com" }, "connect": { "apollo": "apollo" } }
```

```json
{ "name": "searchCompanies", "node": "apollo/search-companies@1", "inputs": { "keywords": [ "retail" ], "locations": [ "brazil" ] }, "connect": { "apollo": "apollo" } }
```

```json
{ "name": "enrichCompany", "node": "apollo/enrich-company@1", "inputs": { "domain": "loja.com" }, "connect": { "apollo": "apollo" } }
```

```json
{ "name": "saveContact", "node": "apollo/save-contact@1", "inputs": { "firstName": "Ana", "lastName": "Silva", "email": "ana@example.com", "company": "Loja", "lists": [ "Site" ] }, "connect": { "apollo": "apollo" } }
```

```json
{ "name": "updateContact", "node": "apollo/update-contact@1", "inputs": { "contactId": "c1", "stageId": "st1" }, "connect": { "apollo": "apollo" } }
```

```json
{ "name": "searchContacts", "node": "apollo/search-contacts@1", "inputs": { "keywords": "ana@example.com" }, "connect": { "apollo": "apollo" } }
```

```json
{ "name": "listSequences", "node": "apollo/list-sequences@1", "inputs": { "name": "Novos" }, "connect": { "apollo": "apollo" } }
```

```json
{ "name": "addToSequence", "node": "apollo/add-to-sequence@1", "inputs": { "sequenceId": "sq1", "contactIds": [ "c1" ], "mailboxId": "m1" }, "connect": { "apollo": "apollo" } }
```

## Use it

`examples/apollo-search-people.json` is ejected as `workflows/v1/apollo-search-people/apollo-search-people.json`: `POST /apollo/search-people` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.apollo.io/reference/apollo-api) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
