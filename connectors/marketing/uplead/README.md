# uplead

Look up companies and the people who work in them with UpLead.

| Node | What it does | Effects |
|---|---|---|
| `uplead/find-company@1` | Reads a company by its domain or name; it takes a credit. `{domain?, name?}` → `{company, creditsLeft}` | `uplead.credit` |
| `uplead/find-person@1` | Reads somebody by their work address, or by name and company domain; it takes a credit. `{email?, firstName?, lastName?, domain?}` → `{id, firstName, lastName, title, email, emailStatus, phone, linkedinUrl, creditsLeft}` | `uplead.credit` |

Errors are the catalog's common codes (STANDARD.md), the message in UpLead's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`uplead`, provider `uplead`:

- `apiKey`: The API key (secret).
- `apiBase`: Optional. Default https://api.uplead.com/v2; the tests point it at the fake.

```bash
blokctl connection add uplead --name uplead --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "findCompany", "node": "uplead/find-company@1", "inputs": { "domain": "acme.com" }, "connect": { "uplead": "uplead" } }
```

```json
{ "name": "findPerson", "node": "uplead/find-person@1", "inputs": { "email": "ada@acme.com" }, "connect": { "uplead": "uplead" } }
```

## Use it

`examples/uplead-find-company.json` is ejected as `workflows/v1/uplead-find-company/uplead-find-company.json`: `POST /uplead/find-company` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.uplead.com) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
