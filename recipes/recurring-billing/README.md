# recurring-billing

Monthly Pix or boleto subscriptions charged through Asaas. An hourly sweep claims the subscriptions that are due and
queues one charge job for each; the job creates the Asaas charge and records it; Asaas's webhook keeps each charge's
status. No node code: `db/query@1`, `db/write@1`, `queue/enqueue@1` and the asaas connector.

| Workflow | What it does |
|---|---|
| `PUT /subscriptions/:id` | `{customer, billingType, valueCents, dayOfMonth}`: creates the subscription, first charge due today, or changes the plan of the caller's own (its next due date stays); 400 under R$ 5,00, past day 28 or for a card, 404 when another user owns the id |
| `GET /subscriptions/:id` | The subscription and its latest 24 charges (`dueDate`, `chargeId`, `status`, `invoiceUrl`) |
| `DELETE /subscriptions/:id` | Cancels it: nothing is claimed for it after this |
| cron, hourly | In one transaction: one `subscription_charges` row per due date (claimed once), the subscription moved to `dayOfMonth` next month, one job per claim |
| queue `billing-charge` | `asaas/create-charge@1` with `externalReference` `sub:<id>:<due date>`, then the charge id, status and invoice URL on its row |
| `POST /webhooks/asaas` | Checks `asaas-access-token` against the connection's `webhookToken` (401 otherwise) and keeps the payment's status |

How it stays at one charge per month:

- the claim is a row keyed by subscription and due date (`ON CONFLICT DO NOTHING`), and the job id is
  `charge:<id>:<due date>`, so two sweeps or two replicas queue it once;
- the job is one durable run: a 429, a timeout or a 5xx from Asaas is retried with backoff, and the retry looks the
  charge up by its `externalReference` before creating one.

```bash
blokctl add recipe recurring-billing    # also adds the asaas connector
blokctl connection add asaas --name asaas --field apiKey='$aact_...' --field webhookToken=<32+ characters>
blokctl dev --workers                   # or blokctl serve --workers in production
```

A card subscription needs a stored card token (Asaas's tokenization) and its own job input: the recipe refuses
`CREDIT_CARD` until you add them. Dates are UTC (`CURRENT_DATE`), and the due day stops at 28 so every month has it.

Tested by `tests/recurring-billing.test.ts` against the asaas connector's fake, with the sweep every minute: a due
subscription is charged once though Asaas answers 503 first, a canceled one never, and the webhook moves a charge
to RECEIVED.
