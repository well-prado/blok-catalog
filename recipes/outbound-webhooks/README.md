# outbound-webhooks

Webhooks for your users, the way Stripe or Svix send them. Each user subscribes URLs to event types; when the app
emits an event for a user, one delivery per subscribed endpoint is written and queued, signed as
[Standard Webhooks](https://www.standardwebhooks.com), sent, retried with backoff when the receiver fails, and kept
in a history the user can read. No node code: `webhook/sign@1`, `http/request@1`, `db/claim@1`, `queue/enqueue@1`,
`json/stringify@1`, `id/uuid@1`, `time/now@1` and `db/*`.

| Workflow | What it does |
|---|---|
| `POST /webhooks/endpoints` | `{url, events: ["order.paid", ...] \| ["*"], description?}` for the signed-in user; 201 the endpoint (`ep_...`) |
| `GET /webhooks/endpoints` | The user's active endpoints |
| `DELETE /webhooks/endpoints/:id` | Stops new deliveries to it (a pending one finishes its attempts; the history stays); 404 when not theirs |
| `POST /webhooks/events` | Role `admin` (the back office), or as a step `"node": "workflows/webhooks/emit@1"` from any workflow: `{eventId, owner, type, data}` → the payload `{type, timestamp, data}`; in one transaction one delivery per subscribed endpoint of `owner` and one `webhook-deliver` job each; 202 `{eventId, deliveries}`. The same `eventId` again makes none |
| queue `webhook-deliver` | `db/claim@1` leases the delivery if it is still pending, then `workflows/webhooks/attempt@1` (called as a step on the claimed row) sends it |
| `workflows/webhooks/attempt@1` | No route: counts the attempt, `webhook/sign@1` with `webhook-id` = the delivery id, `http/request@1` POST of the exact signed body; a 2xx marks it `delivered`; any failure (`onError`) records the error and queues the next attempt after 30 s, 2 min, 10 min, 1 h, 6 h, or after the 6th marks it `failed` |
| `GET /webhooks/deliveries` | The user's history, newest first (`?endpoint=ep_...` for one): `eventType`, `status` (`pending`, `delivered`, `failed`), `attempts`, `lastStatus`, `lastError`, `deliveredAt` |

How it sends each delivery once, and keeps trying:

- **One row per event and endpoint** (`<eventId>.<endpointId>`, `ON CONFLICT DO NOTHING`), and the job id
  `deliver:<delivery>:<attempt>`, so emitting an event twice, or two replicas, queue nothing more.
- **One attempt at a time.** The job claims the row with `db/claim@1` (`where: {id, status: "pending"}`, a 2-minute
  lease; `FOR UPDATE SKIP LOCKED` on Postgres), so a duplicate job finds nothing to claim, and a delivered or failed
  delivery is never sent again.
- **The same `webhook-id` on every attempt**, as Standard Webhooks asks: a receiver that got an attempt whose answer
  was lost drops the repeat by that id.
- **Backoff in the table.** `queries/webhooks/attempt-failed.sql` holds the schedule and the limit (6 attempts):
  change them there.

```bash
blokctl add recipe outbound-webhooks
blokctl connection add secret --name webhooks --field secret=whsec_$(openssl rand -base64 24)
blokctl dev --workers
```

A receiver verifies with any Standard Webhooks library (`new Webhook("whsec_...").verify(body, headers)`), or as
`webhook/verify@1` does in a BLOK app (or the trigger's `"signature": {"scheme": "standard"}`).

## Choices and limits

- **One signing secret for the app, not one per endpoint.** `webhook/sign@1` takes its secret only from a `key`
  connection (so it never sits in the workflow or the run's journal), and a connection is fixed per app: there is no
  way to sign with a secret kept in a table row. So every endpoint verifies with the same secret, which you show in
  your docs or settings page. The risk to weigh: a user who knows that secret can sign a message that another
  user's receiver accepts, if they know its URL. Mitigations today: keep endpoint URLs unguessable (Svix-style
  random paths), and rotate the secret with `previous` on the verifying side. Per-endpoint secrets need the core to
  sign with a secret derived per endpoint (an input such as `derive: "<endpoint id>"`, HMAC of the connection's
  secret, with `crypto/hmac@1` showing the user theirs); this recipe moves to it when the node has it.
- **`@blok/webhooks` covers one part, and is not used.** Its `webhooks/deliver@1` signs one delivery with one
  connection secret in its own `X-Blok-Signature` format (not Standard Webhooks), sends it at once and logs it, with
  no endpoints, queue or backoff. The core's `webhook/sign@1` and `http/request@1` give the standard format and the
  retry control a subscription system needs. Its SSRF check (refusing private addresses) is what `http/request@1`
  does under `blokctl serve` too.
- **Receiver addresses.** A user's URL could point inside your network: under `serve`, `http/request@1` refuses
  loopback, private and metadata addresses (the attempt fails and is retried until the delivery is `failed`); `BLOK_HTTP_ALLOW_PRIVATE=1` lets them through, for local receivers in development only. The URL is only
  checked to start with `http://` or `https://`; require `https://` in the body pattern for production.
- **No disable after repeated failures.** An endpoint that keeps failing stays active; add a cron that sets
  `active = 0` for endpoints whose last N deliveries failed.

Tested by `tests/outbound-webhooks.test.ts` with receivers run by the test (retries 1 s apart and 3 attempts, by
editing the backoff query): an event delivered, signed and verifiable, to each subscribed endpoint of its owner only
and not twice; a failing receiver retried with the same `webhook-id` until it answers 200; a receiver that never
recovers ending `failed` with its error; a removed endpoint getting nothing (and only its owner removing it); emitting
without the admin role and subscribing a non-URL refused.
