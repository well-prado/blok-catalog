# correios

Quotes Correios freight and tracks objects through the Correios CWS API (`api.correios.com.br`), with the prices of
your contract. Weight in grams, sizes in centimetres, money in integer cents (`priceCents`, `currency: "BRL"`).

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `correios/quote@1` | `GET /preco/v1/nacional/{co}` + `GET /prazo/v1/nacional/{co}` per service, joined: `{from: {postalCode}, to: {postalCode}, weightGrams, heightCm, widthCm, lengthCm, objectType?, services? (03220 SEDEX, 03298 PAC)}` → `{quotes: [{serviceId, carrier, service, priceCents, currency, deliveryDays, error?}]}` | `invalid_input` (bad CEP, size or code; a 4xx on the token), `unauthorized` (401: user or access code), `forbidden` (403: the card lacks the API), `not_found`, `rate_limited` (429), `upstream_unavailable` (5xx, no answer, a dropped connection), `timeout` | `correios.read` |
| `correios/track@1` | `GET /srorastro/v1/objetos/{code}?resultado=T`: `{code}` → `{code, delivered, expectedDate?, service?, events: [{code, type, description, detail?, at, city?, state?, unit?}]}` | the same; `not_found` for an object Correios does not know (SRO-020) | `correios.read` |

A quote entry with `error` is a service Correios cannot quote for this object (not in the contract, out of range for
the route or the size), in Correios' words; the other services still get their price. Price comes from `pcFinal`
(`"1.019,90"` → `101990`), delivery days from `prazoEntrega`. Both nodes are reads, so `timeout` is retryable too.

## Connection

`correios`, provider `correios`:

- `user`: the Meu Correios user of the contract.
- `accessCode`: the API access code generated in CWS (Gestão de acesso a APIs). Never in an error message.
- `postingCard`: the posting card (cartão de postagem) of the contract, with the Preço, Prazo and Rastro APIs.
- `apiBase` (optional): `https://apihom.correios.com.br` for homologation, or the fake. Default
  `https://api.correios.com.br`.

```bash
blokctl connection add correios --name correios --field user=<login> --field accessCode=<code> --field postingCard=<cartao>
```

### The token

Every call needs a token from `POST /token/v1/autentica/cartaopostagem` (Basic `user:accessCode`, body
`{"numero": postingCard}`). The nodes keep it in the worker's memory per user and card until five minutes before its
`expiraEm` (at most 23 h), make one request for it however many calls wait, and make a new one once when Correios
answers 401. The contract and DR the token carries go into the price query (`nuContrato`, `nuDR`), so prices are the
contract's.

## Use it

- `examples/correios-quote.json` → `workflows/v1/correios-quote/correios-quote.json`: `POST /shipping/correios/quote`,
  from the store's CEP (`BLOK_PUBLIC_STORE_CEP`).
- `examples/correios-track.json` → `workflows/v1/correios-track/correios-track.json`: `POST /shipping/correios/track`.

Both are for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is the token, preço, prazo and rastro endpoints on `kit/fake-http.ts`: a wrong access code answers 401
`GTW-006`, an unknown token 401, a service out of the contract 400 `PRC-102`, a price without the contract 400, an
unknown object `SRO-020`. `expireTokens()` makes the kept token stale. A test scripts 403, 429, 5xx or a dropped
connection. `tests/cases.test.ts` runs each node's `<name>.test.json` too.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and credentials
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "quote",
    "node": "correios/quote@1",
    "inputs": {
      "from": {
        "postalCode": "${env.BLOK_PUBLIC_STORE_CEP}"
      },
      "to": {
        "postalCode": "${request.body.postalCode}"
      },
      "weightGrams": "${request.body.weightGrams}",
      "heightCm": "${request.body.heightCm}",
      "widthCm": "${request.body.widthCm}",
      "lengthCm": "${request.body.lengthCm}"
    },
    "connect": {
      "correios": "correios"
    }
  },
  {
    "name": "track",
    "node": "correios/track@1",
    "inputs": {
      "code": "${request.body.code}"
    },
    "connect": {
      "correios": "correios"
    }
  }
]
```

## Changelog

### 0.1.0 - 2026-12-20

- `correios/quote@1` and `correios/track@1`: price and delivery time per service, and tracking, through the Correios CWS API with a posting card token.
