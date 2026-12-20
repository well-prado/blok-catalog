# signed-onboarding

B2B onboarding behind a signed contract. A signed-in customer sends its company and who signs for it; the app prints
the contract to PDF, sends it for electronic signature with Clicksign and keeps the envelope; when Clicksign says
everyone signed, the onboarding is `signed` and the account `active`. No node code: the core's `validate/*`,
`db/*` and `render/template@1`, the gotenberg connector and the clicksign connector.

| Workflow | What it does |
|---|---|
| `POST /onboarding` | `{company: {name, document}, signer: {name, email}}`: checks the CNPJ and the e-mail (422), claims the account's onboarding (409 when it has one), renders `templates/onboarding-contract.html`, prints it with `gotenberg/html-to-pdf@1`, sends it with `clicksign/send@1` and keeps the envelope id; 201 `{status: "sent", accountStatus: "pending", envelopeId}` |
| `GET /onboarding` | The caller's onboarding: company, signer, `envelopeId`, `status` (`drafting`, `sent`, `signed`, `declined`, `expired`, `canceled`), `accountStatus` (`pending`, `active`), `signedAt`; 404 before it started |
| `POST /webhooks/clicksign` | Checks `Content-Hmac` (401 otherwise); `close`/`auto_close` → `signed` and the account `active`, `refusal` → `declined`, `deadline` → `expired`, `cancel` → `canceled`; any other event changes nothing and is answered 200 |

How it sends one envelope per account:

- the claim is a row keyed by the account (`sql_constraint_failed` → 409 for a second one), written before anything
  is sent;
- the send is a durable run: a Clicksign outage or 429 retries it in the background (`serve --workers`), and
  `clicksign/send@1` finds the envelope a restarted step made (by the step key in its metadata) instead of sending a
  second; a refusal that will not pass (a bad token, an invalid e-mail) fails the run for good, and the claim's `undo`
  deletes the row so the customer can try again.

```bash
blokctl add recipe signed-onboarding    # also adds the gotenberg and clicksign connectors
blokctl connection add gotenberg --name gotenberg --field url=http://127.0.0.1:3000
blokctl connection add clicksign --name clicksign --field accessToken=<token> --field apiBase=https://sandbox.clicksign.com
CLICKSIGN_WEBHOOK_SECRET=<the webhook's HMAC secret> blokctl dev --workers
```

Things to change:

- **The contract.** `templates/onboarding-contract.html` is a placeholder: write your terms there (it gets `date`,
  `company.name`, `company.document` formatted, `signer.name`, `signer.email`; escaped, since it is `.html`).
  Without a Gotenberg to run, `blokctl node add pdf/create@1` prints a plain PDF from blocks of text instead: replace
  the `page` and `pdf` steps with one `pdf/create@1` step and keep `${pdf.contentBase64}`.
- **Another e-signature provider.** `clicksign/send@1` implements the `esign/send@1` interface, as `zapsign/send@1`
  and `docusign/send@1` do: `blokctl add connector zapsign`, change the `envelope` step's `node` and `connect`, and
  the webhook route's signature check and the event names in `queries/onboarding/envelope-event.sql` for that
  provider's (or poll `zapsign/status@1` / `docusign/status@1`, which answer the same `signed` status).
- **What "active" means.** The webhook only sets `account_status`; to also create the tenant, send a welcome e-mail
  or start billing, add steps after `moved` with `"if": "${moved.rowsAffected} == 1 && ${request.body.event.name} == auto_close"`
  (or queue them with `queue/enqueue@1`).

Why the webhook route uses the trigger's `signature` and not `clicksign/verify-webhook@1`: the node verifies the body
byte for byte, and a BLOK `http` trigger hands a workflow the parsed JSON body, not its raw text. The trigger's
`"signature": {"scheme": "hmac", "header": "content-hmac", "prefix": "sha256="}` checks the same HMAC on the raw bytes,
with the secret from `CLICKSIGN_WEBHOOK_SECRET`. Keep `verify-webhook` for a body that reaches a workflow as text (a
relayed or queued payload).

Tested by `tests/signed-onboarding.test.ts` against the gotenberg and clicksign fakes: the contract printed, sent and
signed through the webhook (the account active), a second onboarding refused, a bad CNPJ or e-mail refused before
anything is sent, a webhook with the wrong signature refused, a refusal declining it, a token Clicksign refuses
freeing the account, and a Clicksign outage retried into exactly one envelope.
