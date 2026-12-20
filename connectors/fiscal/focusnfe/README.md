# focusnfe

Brazilian invoices with [Focus NFe](https://doc.focusnfe.com.br/) (API v2, plain `fetch`, no SDK): NFS-e (services)
and NF-e (products), issued, read and cancelled. The nodes implement the catalog's fiscal interfaces, so an app can
swap Focus NFe for another issuer (`nfeio`) without touching its workflow's shape.

| Node | Implements | What it does | Effects |
|---|---|---|---|
| `focusnfe/issue-nfse@1` | `fiscal/issue@1` | `POST /v2/nfse?ref=`: `{ref?, amountCents, service, customer, municipalCode?, issuer?, issuedAt?, simplesNacional?, natureOfOperation?}` → the invoice | `focusnfe.invoice` |
| `focusnfe/issue-nfe@1` | `fiscal/issue@1` | `POST /v2/nfe?ref=`: `{ref?, amountCents, items[], customer (with address and city), issuer?, natureOfOperation?, finalConsumer?}` → the invoice | `focusnfe.invoice` |
| `focusnfe/get@1` | `fiscal/get@1` | `GET /v2/nfse/:ref` or `/v2/nfe/:ref`: `{id, kind?}` → the invoice | none |
| `focusnfe/cancel@1` | `fiscal/cancel@1` | `DELETE /v2/{nfse,nfe}/:ref` with the justificativa: `{id, kind?, reason (15-255)}` → `{id, status, providerStatus, xmlUrl, messages}` | `focusnfe.cancel` |

The invoice is `{id, kind, status, providerStatus, number, verificationCode, accessKey, pdfUrl, xmlUrl, messages}`.
`id` is the ref. `status` is the shared word: `processing` (Focus's `processando_autorizacao`), `authorized`
(`autorizado`), `rejected` (`erro_autorizacao`, `denegado`: `messages` say why), `cancelled` (`cancelado`,
`substituido`). `providerStatus` keeps Focus's own word. `xmlUrl`, and the NF-e's `pdfUrl` (DANFE), are Focus's
`caminho_*` paths made absolute; the NFS-e's `pdfUrl` is Focus's `url_danfse`.

**Money is in centavos** (`amountCents: 4990` is R$ 49,90), converted to Focus's decimal from its digits, never by
float division. An NF-e's `amountCents` must equal the sum of its items (`quantity` × `unitPriceCents`, whole
quantities), checked before anything is sent. `customer.document` is a CPF (11 digits) or CNPJ (14).

## Issuing is asynchronous

Focus queues a note and the city hall (NFS-e) or SEFAZ (NF-e) authorizes it later. Issue answers `processing`; the
workflow polls `focusnfe/get@1` with the same `id` (a `wait` with a timeout between polls, or a queued job) until
`authorized` or `rejected`. A rejected note's ref is used up only for that attempt: fix the input and issue again.

## Issuing twice

The ref is Focus's idempotency key: Focus refuses a ref it already has (422). Each issue node takes `ref` from its
input (an order id is the best one) or derives `blok-<sha256(ctx.stepKey)>` from the step key, the same on every
retry and replay. So:

- a step that has started before (`ctx.stepStarts > 1`) reads the note by ref first and answers it;
- a 422 on issue reads the ref: a note there is answered (a retry whose first answer was lost), none means the input
  was refused (`invalid_input`, with Focus's messages);
- `timeout` and `upstream_unavailable` are `retryable`: the retry cannot make a second note.

Outside a run (no step key), issue needs an explicit `ref`.

## Errors

| Code | Focus NFe | Retryable |
|---|---|---|
| `invalid_input` | 400, 422 (validation, with Focus's `mensagem` and `erros`), and input refused before sending | no |
| `unauthorized` | 401, or no `token` in the connection. The message never carries the token | no |
| `forbidden` | 403 (the token's company cannot issue this) | no |
| `not_found` | 404 (get and cancel: no note with that ref) | no |
| `conflict` | cancel: the note is not authorized (still processing, rejected) | no |
| `provider_rejected` | cancel: Focus answered `erro_cancelamento` (a closed window); its messages | no |
| `rate_limited` | 429 | yes |
| `upstream_unavailable` | 5xx, connection refused or dropped, DNS | yes |
| `timeout` | no answer in 10 s | yes (the ref makes it safe) |

## Connection

`focusnfe`, provider `focusnfe`: `token` (secret), `sandbox` (`"true"` for homologação), `apiBase` (optional
override), and the issuer's `cnpj`, `inscricaoMunicipal`, `codigoMunicipio`, used when an input has no `issuer`.

```bash
blokctl connection add focusnfe --name focusnfe --field token=<token> --field sandbox=true \
  --field cnpj=<cnpj> --field inscricaoMunicipal=<im> --field codigoMunicipio=<ibge>
```

## Use it

The nodes share `nodes/v1/focusnfe/lib/client.ts`, the module `focusnfe/lib@1` each contract names in `uses`: eject `nodes/v1/focusnfe/` whole.
`examples/focusnfe-issue-nfse.json` is ejected as `workflows/v1/focusnfe-issue-nfse/focusnfe-issue-nfse.json`:
`POST /fiscal/nfse` for a signed-in caller issues the note with the order id as its ref and answers `{id, status}`.

Each city's NFS-e takes its own fields (service codes, ISS rate, inscrição municipal); Focus documents each city at
`focusnfe.com.br/guides/nfse/municipios-integrados/`. Test in homologação first where the city has one.

## Fake and tests

`fake/server.ts` stands in for `/v2/nfse` and `/v2/nfe` (issue by ref, read, cancel), answering in Focus's shapes:
Basic auth, a known ref refused with 422, validation as 422 `{codigo, mensagem, erros}`, 404 `nao_encontrado`,
cancel answered at once (`cancelado`, or `erro_cancelamento` for a justificativa containing `PRAZO EXPIRADO`).
`authorize(kind, ref)` and `reject(kind, ref)` stand for the city hall or SEFAZ; `loseNextAnswer()` acts and then
drops the connection. The fake does not check a city's own NFS-e rules or the NF-e tax fields.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and token
```

## Example step

From `examples/focusnfe-issue-nfse.json`:

```json
{
  "name": "nfse",
  "node": "focusnfe/issue-nfse@1",
  "inputs": {
    "ref": "${request.body.orderId}",
    "amountCents": "${request.body.amountCents}",
    "service": {
      "description": "${request.body.description}",
      "serviceCode": "${request.body.serviceCode}"
    },
    "customer": {
      "name": "${request.body.customer.name}",
      "document": "${request.body.customer.document}",
      "email": "${request.body.customer.email}"
    }
  },
  "connect": {
    "focusnfe": "focusnfe"
  }
}
```

## Changelog

- 0.1.0 (2026-12-20): first version, with `focusnfe/cancel@1`, `focusnfe/get@1`, `focusnfe/issue-nfe@1`, `focusnfe/issue-nfse@1` (Plane CAT-13).
