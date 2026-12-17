# webhook-to-slack

Takes a signed webhook from any service, answers it at once, and posts its text to a Slack channel from a queue,
so a slow or failing Slack never makes the sender wait or resend.

| Workflow | What it does |
|---|---|
| `POST /webhooks/inbound` | Checks the HMAC-SHA256 signature in `x-signature` (`sha256=<hex>`, secret `INBOUND_WEBHOOK_SECRET`), queues the event and answers 202; 401 when the signature is wrong |
| queue `inbound-notify` | Posts the event's `text` to `BLOK_PUBLIC_SLACK_CHANNEL` with `slack/send-message@1`; retried while Slack is down |

The job id is `inbound:<event id>`, so an event the sender delivers twice is posted once.

```bash
blokctl add recipe webhook-to-slack     # also adds the slack connector
blokctl connection add slack --name slack --field botToken=xoxb-...
INBOUND_WEBHOOK_SECRET=... BLOK_PUBLIC_SLACK_CHANNEL=C0123456 blokctl dev --workers
```

To read another sender's events, change the signature header, prefix and secret in `receive.json` and the fields
the job reads in `notify.json`.

Tested by `tests/webhook-to-slack.test.ts` against the slack connector's fake: a signed event is posted, a repeated
one is posted once, a forged one never, and one sent while Slack answers 503 goes out when it is back.
