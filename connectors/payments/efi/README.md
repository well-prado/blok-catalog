# efi

Pix in Brazil with Efí's Pix API (formerly Gerencianet; the BCB Pix API standard, plain `fetch`, no SDK), behind the
catalog's `payment/*` interfaces, so an app can move between Efí, Pagar.me and other PSPs without rewriting its
workflows. **Amounts are integer cents in and out**; Efí's `valor` strings (`"49.90"`) are converted by their digits,
never through a floating-point number (`tests/efi.test.ts` round-trips every cent from 0 to 100 000).

| Node | Implements | What it does | Effects |
|---|---|---|---|
| `efi/pix-create-charge@1` | `payment/charge@1` (method `pix` only) | `PUT /v2/cob/:txid`, then `GET /v2/loc/:id/qrcode` → the charge with its QR | `efi.charge` |
| `efi/pix-get@1` | `payment/get@1` | `GET /v2/cob/:txid` → the charge, with what was received and refunded | none |
| `efi/pix-refund@1` | `payment/refund@1` | `PUT /v2/pix/:e2eId/devolucao/:id`, all that is left or `amountCents`; by txid or endToEndId | `efi.refund` |
| `efi/pix-refund@2` | none | The same refund, with `amountCents` or `full: true`: one must come. **Use this one.** | `efi.refund` |
| `efi/verify-webhook@1` | `payment/verify-webhook@1` | the `hmac` on the registered URL + a fresh read of each Pix | none |

The charge is `{id (the txid), status, provider ("efi"), providerStatus, method: "pix", amountCents, paidCents, refundedCents, currency,
endToEndId, pix: {copyPaste, qrCode, expiresAt, location, viewUrl}}`. `qrCode` is the image as a
`data:image/png;base64,...` URL (create only; `pix-get` answers `null` there and keeps `copyPaste`). `status` is the
family's: `pending` (ATIVA), `paid` (CONCLUIDA), `partially_refunded`, `refunded`, `canceled` (REMOVIDA_*); Efí's own
stays in `providerStatus`. `refundedCents` counts every devolução not `NAO_REALIZADO`, those still `EM_PROCESSAMENTO`
included, so a refund in flight is never asked for twice. An immediate cob has no due date: a boleto or card is not
this connector's (`invalid_input`).

## Errors

Only the catalog's common codes. `rate_limited`, `upstream_unavailable` and `timeout` are `retryable` on every node.

| Code | Efí |
|---|---|
| `invalid_input` | 400 (the message is Efí's `nome: mensagem`); or refused locally before sending (an amount above what is left to refund, a bad txid) |
| `unauthorized` | 401; refused client credentials; no `clientId`/`clientSecret`/`pixKey`; an https base without `certificatePem`/`privateKeyPem`; no `webhookHmac` for `verify-webhook` |
| `invalid_signature` | `verify-webhook`: the call's `hmac` is missing or does not match `webhookHmac` |
| `forbidden` | 403: the application lacks the scope (`cob.write`, `pix.write`, ...) |
| `not_found` | 404: an unknown txid or Pix (in `verify-webhook`, a forged endToEndId) |
| `conflict` | a txid or devolução id already naming another amount; a refund of a charge not paid, or of a Pix fully refunded |
| `provider_rejected` | a devolução Efí answers `NAO_REALIZADO` |
| `rate_limited` | 429 |
| `upstream_unavailable` | 5xx, a refused or dropped connection, an answer that is not JSON |
| `timeout` | no answer in 10 s |

## Charging and refunding twice

Efí takes no idempotency header, but the Pix API names what it creates by the caller's id:

- **`pix-create-charge`** derives the txid from `ctx.stepKey` (the first 35 hex characters of its SHA-256; yours when
  given). A step that has started before reads that txid first and answers the cob it finds; a `PUT` that finds the
  txid taken (409) reads it back. Either way the cob must be for the same amount and Pix key, else `conflict`: a txid
  never names two charges. So a timeout or a dropped answer after Efí made the cob is safe to retry.
- **`pix-refund`** derives the devolução id from `ctx.stepKey` the same way. It reads the Pix first: a devolução already
  carrying that id is answered without sending; a `PUT` that finds the id taken (409) reads it back (same amount, else
  `conflict`). `tests/efi.test.ts` loses the answer after Efí took a devolução and proves the replay sends nothing.

Outside a run (no `ctx.stepKey`) both ids are random.

## Authentication and mTLS

Every request, the token one included, carries the account's client certificate: Efí issues it as a `.p12`; convert it
to PEM (`openssl pkcs12 -in cert.p12 -out cert.pem -nodes -legacy`, then put the `CERTIFICATE` block in
`certificatePem` and the `PRIVATE KEY` block in `privateKeyPem`). The handler hands them to Bun's `fetch` as
`tls: {cert, key}` whenever the base is `https`. The token is OAuth2 client credentials (`POST /oauth/token`, Basic
`clientId:clientSecret`), kept per worker until a minute before it expires and renewed once on a 401.

**The fake does not exercise mTLS**: it runs plain HTTP, and on an `http` base no certificate is sent. A test checks,
with a stubbed `fetch`, that every request to an `https` base carries `tls: {cert, key}` and that `sandbox` picks
`https://pix-h.api.efipay.com.br`. Run it once against Efí's homologation API before trusting a new certificate.

## Webhooks

Efí calls the URL registered for the Pix key (`PUT /v2/webhook/:chave`, with `/pix` appended unless the URL ends in
`?ignorar=`), and documents two protections:

1. **mTLS (Efí's default).** Efí presents its own client certificate; the server that terminates TLS for the app must
   require it and trust Efí's chain (`https://certificados.efipay.com.br/webhooks/certificate-chain-prod.crt`, or
   `...-homolog.crt` for the sandbox). That is the reverse proxy's or load balancer's job (nginx
   `ssl_verify_client on`), not a node's: the node never sees the TLS handshake. Efí also lets you register with
   `x-skip-mtls-checking: true` when the host cannot do this.
2. **The `hmac` on the URL.** Register the URL as `https://your.app/webhooks/efi?hmac=<secret>&ignorar=` and bind the
   same secret as the connection's `webhookHmac`. `verify-webhook` compares the call's `hmac` query parameter with it
   in constant time; a mismatch is `invalid_signature`. With skip-mTLS this, plus Efí's documented calling IP
   (`34.193.116.226`) at the edge, is what Efí recommends.

On top of both, **`confirm` (default `true`)** reads each Pix the callback names again (`GET /v2/pix/:e2eId`) and
answers from that read, never from the payload: a forged callback can only name a real Pix, and then only shows its
true amount and refunds. Efí's registration test (`{"evento": "teste_webhook"}`) is answered with `payments: []`.

Input and output follow `payment/verify-webhook@1`: the request's `headers` and the body as `rawBody` (its text, or
the parsed object: no signature covers its bytes, so `${request.body}` serves). The interface carries no query string,
so the `hmac` comes as the node's own optional `hmac` input (`${request.query.hmac}`), or, when that is absent, from an
`x-efi-hmac` header that a proxy in front copies it into (a caller that knows only the interface then works too). When
`hmac` is given it is the one checked. It answers `valid: true` and `event: {type}` (`pix`, or `teste_webhook`), plus
`confirmed` and `payments` (each Pix's `id` (txid or null), `endToEndId`, `status`, `method`, `amountCents`,
`paidCents`, `refundedCents`, `paidAt`):

```json
{ "name": "hook", "node": "efi/verify-webhook@1",
  "inputs": { "headers": "${request.headers}", "rawBody": "${request.body}", "hmac": "${request.query.hmac}" },
  "connect": { "efi": "efi" } }
```

## Connection

`efi`, provider `efi`: `clientId`, `clientSecret`, `certificatePem`, `privateKeyPem`, `pixKey`; optional `sandbox`
(`true` for homologation), `apiBase` (overrides the base; the tests point it at the fake), `webhookHmac`.

```bash
blokctl connection add efi --name efi --field clientId=<Client_Id> --field clientSecret=<Client_Secret> \
  --field certificatePem="$(cat cert.pem)" --field privateKeyPem="$(cat key.pem)" \
  --field pixKey=<chave> --field sandbox=true --field webhookHmac=<secret>
```

## Use it

The nodes share `nodes/v1/efi/lib/client.ts`: eject `nodes/v1/efi/` whole. `examples/efi-pix-charge.json` is ejected as
`workflows/v1/efi-pix-charge/efi-pix-charge.json`: `POST /efi/pix` for a signed-in caller makes the Pix charge and
answers its copy-paste code and QR image.

## Fake and tests

`fake/server.ts` stands in for `POST /oauth/token`, `/v2/cob/:txid` (PUT, GET), `/v2/loc/:id/qrcode`, `/v2/pix/:e2eId`
and `/v2/pix/:e2eId/devolucao/:id` (PUT, GET), in the shapes Efí documents: `valor` as decimal strings, errors as
`{nome, mensagem}`, 409 for a txid or devolução id used before, a refund above what is left refused, and a R$ 0,01
refund `NAO_REALIZADO` as Efí's sandbox simulates it. `POST /__fake/cob/:txid/pay` stands for the payer paying;
`expireTokens()` makes every token stale; `loseNextAnswer(n)` acts and then drops the connection (Bun's `fetch`
resends a `PUT` once on a reused connection, so a test loses two). Not covered: mTLS (above), cobs with due dates
(`cobv`), Pix sent out, webhook registration, and devoluções settling over time (`EM_PROCESSAMENTO` stays as answered).
Each node's `<name>.test.json` (the cases `blokctl test` runs, no network) also runs in `bun test`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and credentials
```

## Refunding a part, or everything

An amount that never arrived refunds nothing. In `efi/pix-refund@1` it is optional and leaving it out refunds everything, so a
misspelled template (`${request.body.amuont}`) gives the whole sale back with no error. `efi/pix-refund@2` takes `amountCents`,
or `"full": true` for all that is left; with neither, or with both, it is `invalid_input` and nothing is sent.
`efi/pix-refund@1` keeps working as it was. `efi/pix-refund@2` implements `payment/refund@2` (BLOK 3.0.0-beta.33 or newer), which a step may name in its place.

## Changelog

- 0.3.0 (CAT-88): `efi/pix-refund@2` implements `payment/refund@2`.
- 0.2.0 (CAT-87): `efi/pix-refund@2` refuses a refund with no amount unless the step says `"full": true`. `efi/pix-refund@1` is unchanged.
- 0.1.0 (2026-12-20): first version, with `efi/pix-create-charge@1`, `efi/pix-get@1`, `efi/pix-refund@1`, `efi/verify-webhook@1` (Plane CAT-11).
