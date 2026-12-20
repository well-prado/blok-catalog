# invoice-on-paid

Issues the NFS-e of every confirmed payment and e-mails it. A confirmed payment (your PSP's webhook, or any service)
queues one issue job; the job sends the note to Focus NFe, which has the city hall authorize it later, so a check job
polls the note until it is authorized or rejected; the status, number, verification code and PDF/XML links are kept,
and Resend sends the customer the PDF link once. No node code: `validate/*`, `db/*`, `queue/enqueue@1`,
`json/stringify@1`, `render/template@1`, the focusnfe connector (`issue-nfse`, `get`) and resend (`send-email`).

| Workflow | What it does |
|---|---|
| `POST /invoices/payments` | A confirmed payment, signed as Standard Webhooks with `INVOICE_EVENTS_SECRET` (401 otherwise): `{paymentId, amountCents, description, customer: {name, document, email}}`; checks the CPF/CNPJ and e-mail (422), then in one transaction keeps the invoice under `paymentId` and queues `invoice-issue`; 202 `{received, invoiceId, queued}` (`queued: 0` for a payment it has) |
| queue `invoice-issue` | `focusnfe/issue-nfse@1` with `ref` = the payment id, the service code from `BLOK_PUBLIC_NFSE_SERVICE_CODE`; keeps the answer; queues the first check in 30 s (or the e-mail, if Focus answered authorized) |
| queue `invoice-check` | Counts the check, `focusnfe/get@1` by ref, keeps the answer; still `processing`: the next check in 30 s, up to 20 (10 minutes), then `gave_up`; `authorized`: queues the e-mail |
| queue `invoice-email` | `templates/invoice-email.html` through `resend/send-email@1` from `BLOK_PUBLIC_INVOICE_FROM`: the note's number, verification code and PDF link; marks it e-mailed |
| `GET /invoices/:id` | For the back office (role `admin`): `status` (`queued`, `processing`, `authorized`, `rejected`, `gave_up`, `cancelling`, `cancelled`), Focus's word, number, links, Focus's messages (JSON), `checks`, `authorizedAt`, `emailedAt` |

How each payment gets one note and one e-mail:

- **One claim.** The invoice's primary key is the payment id (`ON CONFLICT DO NOTHING`), and the issue job's id is
  `nfse:<payment id>`, so a webhook delivered twice queues one job.
- **One note.** The payment id is the note's `ref`, Focus's idempotency key: Focus refuses a second note with it, and
  a retried issue step (an outage, a timeout: all retryable) reads the note it made instead of sending another.
- **One e-mail.** The e-mail job's id is `nfse-mail:<payment id>` (queued once, by whichever job sees `authorized`
  first) and the step key is Resend's idempotency key, so a retried send goes once.
- **Checks in a chain.** Each check queues the next with its own id (`nfse-check:<id>:<n>`), so there is one chain
  per note; a note decided (authorized, rejected) is never written over by a late answer.

```bash
blokctl add recipe invoice-on-paid    # also adds the focusnfe and resend connectors
blokctl connection add focusnfe --name focusnfe --field token=<token> --field sandbox=true \
  --field cnpj=<issuer CNPJ> --field inscricaoMunicipal=<IM> --field codigoMunicipio=<IBGE code>
blokctl connection add resend --name resend --field apiKey=re_...
INVOICE_EVENTS_SECRET=whsec_... BLOK_PUBLIC_NFSE_SERVICE_CODE=0107 BLOK_PUBLIC_INVOICE_FROM='Notas <notas@example.com>' \
  blokctl dev --workers
```

## Feeding it payments

- **From your own payment webhook** (the `pix-checkout` or `recurring-billing` recipes): add, after the step that
  marks the order paid, a step that calls this recipe's route workflow inside the run, with no HTTP and no signature:

  ```json
  {
    "name": "invoice",
    "node": "workflows/invoices/payment@1",
    "if": "${moved.rowsAffected} == 1 && ${request.body.event} == PAYMENT_RECEIVED",
    "inputs": {
      "paymentId": "${request.body.payment.id}",
      "amountCents": "${order.rows.0.amountCents}",
      "description": "${order.rows.0.description}",
      "customer": { "name": "...", "document": "...", "email": "..." }
    }
  }
  ```

  (read the order and its buyer first with a `db/query@1` step).
- **From another service** of the project or outside it: `POST /invoices/payments`, signed with `webhook/sign@1`
  (the same `whsec_` secret in its `key` connection) and sent with `http/request@1`.

## Choices

- **Polling with `focusnfe/get@1`, not Focus's webhook.** Focus can call a URL when a note is decided, but it does
  not sign the body, and a missed call leaves a note waiting forever; a chain of
  delayed checks finishes even when no call comes. To use the webhook as well, add a route that checks that header and
  queues an `invoice-check` job: the check reads the note and records it like any other.
- **NFe.io instead of Focus NFe.** `nfeio/issue-nfse@1` implements the same `fiscal/issue@1` interface and
  `nfeio/get@1` the `fiscal/get@1` one: `blokctl add connector nfeio`, change the `nfse` and `note` steps' `node`
  and `connect`, pass the payment id as `externalId` instead of `ref`, and read the note with the id the issue
  answered (`external:<payment id>` works too).
- **The service code** is one for every note (`BLOK_PUBLIC_NFSE_SERVICE_CODE`); cities that ask for
  `municipalTaxCode` or `issRate` need them on the `service` input (`focusnfe` README).
- **A link, not an attachment.** The e-mail carries the city hall's PDF link (`pdfUrl`), which stays valid; Resend's
  node sends no attachments.

Tested by `tests/invoice-on-paid.test.ts` against the focusnfe and resend fakes, with checks every second: a payment
issued, polled while processing, authorized and e-mailed once with its PDF link; the same payment twice making one
note; a wrong or missing signature refused; an invalid CPF refused; a rejected note keeping Focus's messages and
sending nothing; and a Focus outage retried into one note.
