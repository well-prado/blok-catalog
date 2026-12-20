# viacep

Looks up a Brazilian postal code (CEP) on [ViaCEP](https://viacep.com.br): street, complement, neighborhood, city,
state and the city's IBGE code, DDD and region. ViaCEP is free and needs no key. The node is a read: `effects: []`.
For coordinates, or a fallback across several CEP sources, see `brasilapi/cep@1`.

| Node | What it does | Errors |
|---|---|---|
| `viacep/lookup@1` | `GET /ws/{cep}/json/`: `{cep}` → `{cep, street, complement, neighborhood, city, state, stateName, region, ibgeCode, ddd}` (empty fields answer null) | `invalid_input`, `not_found`, `rate_limited`, `upstream_unavailable` |

The CEP is checked before any request: 8 digits, the hyphen allowed (`01001000`, `01001-000`), else `invalid_input`.
ViaCEP answers an unknown CEP with HTTP 200 `{"erro": true}` (or `"true"`): the node says `not_found`. Its HTML 400
(a malformed CEP) is `invalid_input`, 404 `not_found`, 429 `rate_limited`; a 5xx, a dropped connection, no answer in
15 s or a 200 without a JSON object is `upstream_unavailable`. Nothing is ever written, so both retryable codes are
safe to retry.

## Connection

`viacep`, provider `viacep`, optional: without it (or without `apiBase`) the node calls `https://viacep.com.br`.

- `apiBase` (optional): a ViaCEP mirror, or the fake.

## Use it

```json
{ "name": "address", "node": "viacep/lookup@1", "inputs": { "cep": "${request.body.cep}" } }
```

`examples/viacep-address.json` is ejected as `workflows/v1/viacep-address/viacep-address.json`: `GET /address/:cep`,
rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is ViaCEP's `/ws/{cep}/json/` on `kit/fake-http.ts`: `01001000` (Praça da Sé) and `78175000` (a
whole-city CEP with empty fields) answer their address, any other 8 digits `{"erro": "true"}`, anything else an HTML
400. A test scripts 404, 429, 5xx, a non-JSON 200 or a dropped connection.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, to bind as apiBase
```

## Changelog

- 0.1.0: `viacep/lookup@1`.
