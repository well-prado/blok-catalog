# service-webhooks

The app registers its own webhook at the services it listens to. Nobody copies an address into a service's screen, or a
signing secret out of it. It comes with Stripe; every connector with an `ensure-webhook@1` node takes the same steps.

| Workflow | What it does |
|---|---|
| cron `service-webhooks/ensure` | Every hour, and by hand after a publish: leaves one webhook for this environment at Stripe, at `BLOK_PUBLIC_URL/webhooks/stripe`, and keeps its id and encrypted secret |
| `POST /webhooks/stripe` | Checks a notice with that secret and takes each event once; **put what your app does here** |

- **Publishing twice leaves one.** The webhook is found by the id kept in `service_webhooks`, else by its address.
- **A new domain moves it.** Change `BLOK_PUBLIC_URL`, and the next run changes the same webhook, with the same secret.
- **A preview never takes production's.** Each row belongs to an environment, so a preview, even on a copy of production's
  database, finds none of its own and makes one. A preview that copied both variables asks for production's address again, and changes nothing.
- **The secret is never in plain.** The node encrypts what Stripe gives, the table keeps that text, and `sealed` opens it into the
  connection only at the call that checks a notice.
- **It heals.** A webhook deleted by hand, or turned off by the service after failures, is back within the hour.

```bash
blokctl add recipe service-webhooks
blokctl connection add stripe --name stripe --field secretKey=<sk_...>
blokctl connection add secret --name webhook-key --field secret=$(openssl rand -hex 32)
```

## At publish

Set two variables in each environment: `BLOK_PUBLIC_URL`, the address people reach it at, and `BLOK_PUBLIC_ENVIRONMENT`, a name no
other environment has. Then run it once the new version answers:

```bash
blokctl run workflows/service-webhooks/ensure@1 --input '{}' --db "$DATABASE_URL"
blokctl cloud run <app> -- blokctl run workflows/service-webhooks/ensure@1 --input '{}'   # on BLOK Cloud
```

Without that command, the hourly run does it (`blokctl serve --workers`). Before you delete a preview, delete its webhook with
`stripe/delete-webhook@1`: Stripe takes 16 endpoints an account.

## Another service

Copy `ensure` and `stripe` with the other connector's nodes and its name in `service`. What changes:

| Service | Where its secret comes from |
|---|---|
| Stripe, Asana, ClickUp | the service: `secretSealed`, as here |
| GitHub, GitLab, WooCommerce, Typeform, Calendly, Cal.com, Asaas | you: the connection's `webhookSecret` (`webhookToken` for Asaas), which the node sets; no `key`, no `sealed` |
| Shopify, Trello | the app's own secret, already in the connection |
| PayPal | none: give the kept `webhook_id` to `paypal/verify-webhook@1` as `webhookId` |

Mercado Pago has no public call that sets an application's webhook: use its screen, or `notificationUrl` on each payment.
HubSpot's needs a developer key and gives an app one address for all, so a preview would take production's: use its screen.

Tested by `tests/service-webhooks.test.ts`, in a real app against a fake Stripe that keeps the webhooks it is given. It needs BLOK
3.0.0-beta.24 or later (`sealed`).
