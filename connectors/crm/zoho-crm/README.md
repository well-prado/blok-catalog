# zoho-crm

Upsert Zoho CRM records of any module and query them with COQL through the Zoho CRM API v8.

| Node | What it does | Effects |
|---|---|---|
| `zoho-crm/upsert-records@1` | Inserts or updates up to 100 records of a module, matched by its unique fields (Email for Leads and Contacts) or duplicateCheckFields. Each record answers for itself. `{module, records, duplicateCheckFields?, triggers?}` → `{results}` | `zoho.write` |
| `zoho-crm/query@1` | Reads records with a COQL select (up to 200 a page by its limit clause). `{query}` → `{records, more}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Zoho CRM's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`zoho`, provider `zoho`:

- `accessToken`: An OAuth access token with ZohoCRM.modules.ALL and ZohoCRM.coql.READ (secret). It lasts an hour; BLOK renews it for a connected account.
- `apiBase`: Optional. Your data center's API domain, default https://www.zohoapis.com (.eu, .in, .com.au, ...).

```bash
blokctl connection add zoho --name zoho --field accessToken=<accessToken>
```

## Steps

```json
{ "name": "upsertRecords", "node": "zoho-crm/upsert-records@1", "inputs": { "module": "Leads", "records": [ { "Last_Name": "Lovelace", "Email": "ada@example.com" }, { "Email": "x" } ], "duplicateCheckFields": [ "Email" ] }, "connect": { "zoho": "zoho" } }
```

```json
{ "name": "query", "node": "zoho-crm/query@1", "inputs": { "query": "select Last_Name from Leads where Email = 'ada@example.com'" }, "connect": { "zoho": "zoho" } }
```

## Use it

`examples/zoho-crm-upsert-records.json` is ejected as `workflows/v1/zoho-crm-upsert-records/zoho-crm-upsert-records.json`: `POST /zoho-crm/upsert-records` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://www.zoho.com/crm/developer/docs/api/v8/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add zoho --name zoho-app --field clientId=... --field clientSecret=...
blokctl connection connect zoho --connector zoho-crm
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. `apiBase` comes with the token. Outside the United States give the client connection a
`dc` field, the end of your Zoho address: `zoho.eu`, `zoho.in`, `zoho.com.au`, `zoho.jp`, `zoho.com.cn`, `zoho.sa` or
`zohocloud.ca`.

## Changelog

- 0.1.3: `blokctl connection connect` signs in and renews the token (Plane CAT-105).
- 0.1.0: first release.
