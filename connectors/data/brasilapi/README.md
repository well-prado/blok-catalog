# brasilapi

Brazilian public data from [BrasilAPI](https://brasilapi.com.br/docs): postal codes (CEP) with coordinates, companies
by CNPJ (Receita Federal data), the list of banks and the national holidays of a year. BrasilAPI is free and needs no
key. Every node is a read: `effects: []`.

| Node | What it does | Errors |
|---|---|---|
| `brasilapi/cep@1` | `GET /api/cep/v2/{cep}`: `{cep}` → `{cep, state, city, neighborhood, street, service, location}` (`location` is `{latitude, longitude}` or null; street and neighborhood are null for a whole-city CEP) | `invalid_input`, `not_found`, `rate_limited`, `upstream_unavailable` |
| `brasilapi/cnpj@1` | `GET /api/cnpj/v1/{cnpj}`: `{cnpj}` → `{cnpj, legalName, tradeName, status, statusDate, openedAt, legalNature, size, shareCapital, mainActivity, secondaryActivities, address, partners}` | `invalid_input`, `not_found`, `rate_limited`, `upstream_unavailable` |
| `brasilapi/banks@1` | `GET /api/banks/v1`: `{}` → `{banks: [{code, ispb, name, fullName}]}` (`code` null for an institution without a COMPE code) | `rate_limited`, `upstream_unavailable` |
| `brasilapi/holidays@1` | `GET /api/feriados/v1/{year}`: `{year}` → `{year, holidays: [{date, name, type}]}` | `invalid_input`, `rate_limited`, `upstream_unavailable` |

Error mapping: 400/422 `invalid_input`, 404 `not_found` (for holidays a 404 means a year BrasilAPI does not cover, so
`invalid_input`), 429 `rate_limited`, 5xx, a dropped connection, no answer in 15 s or a 200 without JSON
`upstream_unavailable`. The message is BrasilAPI's own `message` when it gives one. Nothing is ever written, so both
retryable codes are safe to retry.

## Checked before any request

- **CEP**: 8 digits, the hyphen allowed (`01001000`, `01001-000`); anything else is `invalid_input`.
- **CNPJ**: 14 characters, punctuation allowed (`19.131.243/0001-97`), with both check digits computed (módulo 11);
  all-equal digits are refused. The alphanumeric CNPJ that Receita Federal issues since July 2026
  (`12.ABC.345/01DE-35`: letters in the first 12 characters, each worth its char code minus 48) passes too.
- **Year**: a whole number from 1900 to 2199, the range BrasilAPI covers.

The CNPJ answer keeps only fields that stay stable across BrasilAPI's sources. Partners are summarized as name, role
(`qualificacao_socio`) and since when: no masked CPF, no age range. Contact fields (phone, e-mail) are left out.

## Connection

`brasilapi`, provider `brasilapi`, optional: without it (or without `apiBase`) the nodes call
`https://brasilapi.com.br`.

- `apiBase` (optional): a BrasilAPI mirror, or the fake.

```bash
blokctl connection add brasilapi --name brasilapi --field apiBase=https://brasilapi.com.br   # only to change the base
```

## Use it

```json
{ "name": "address", "node": "brasilapi/cep@1", "inputs": { "cep": "${request.body.cep}" } }
```

```json
{ "name": "company", "node": "brasilapi/cnpj@1", "inputs": { "cnpj": "${request.params.cnpj}" }, "connect": { "brasilapi": "brasilapi" } }
```

```json
{ "name": "banks", "node": "brasilapi/banks@1", "inputs": {} }
```

```json
{ "name": "holidays", "node": "brasilapi/holidays@1", "inputs": { "year": 2027 } }
```

`examples/brasilapi-company.json` is ejected as `workflows/v1/brasilapi-company/brasilapi-company.json`: `GET
/companies/:cnpj` for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` answers the four endpoints on `kit/fake-http.ts` with BrasilAPI's shapes: CEP `01001000` (with
coordinates) and `78175000` (a whole-city CEP without them), CNPJ `19131243000197`, three banks (one without a code),
three holidays for any year in range; anything else is BrasilAPI's 404. A test scripts 400, 429, 5xx, a non-JSON 200
or a dropped connection.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, to bind as apiBase
```

## Changelog

- 0.1.0: `brasilapi/cep@1`, `brasilapi/cnpj@1`, `brasilapi/banks@1`, `brasilapi/holidays@1`.
