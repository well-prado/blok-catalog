# approvals-whatsapp

A workflow asks people on WhatsApp (Meta's Cloud API) and waits for the answer, with [`@blok/approvals`](https://github.com/well-prado/blok/blob/main/docs/guides/approvals.md).

| Workflow | What it does |
|---|---|
| queue `approvals-whatsapp` | One person, one template: Approve, Refuse and a link to the question's page |
| `GET /webhooks/approvals/whatsapp` | Meta's check of the address: gives the challenge back when the verify token is the connection's |
| `POST /webhooks/approvals/whatsapp` | Checks Meta's signature (401 otherwise) and queues each message once |
| queue `approvals-whatsapp-pressed` | Takes the answer, wakes the run that waits and tells the person the outcome |

```bash
blokctl add recipe approvals-whatsapp     # also adds the whatsapp-cloud connector, @blok/approvals and @blok/mail
blokctl connection add whatsapp-cloud --name whatsapp --field accessToken=<system user token> \
  --field phoneNumberId=<id> --field appSecret=<the Meta app's secret> --field verifyToken=<words you choose>
BLOK_PUBLIC_APP_URL=https://<your app> BLOK_PUBLIC_WHATSAPP_LANGUAGE=en_US blokctl serve --workers
```

Outside the 24 hours after a person's last message, WhatsApp takes only templates Meta approved, and Meta charges for
them. Create these two in WhatsApp Manager, in the language of `BLOK_PUBLIC_WHATSAPP_LANGUAGE`; the words are yours, the
three variables and the order of the buttons are not:

| Template | Body | Buttons, in this order |
|---|---|---|
| `approval_buttons` | `Hello {{1}}, your answer is needed: {{2}}. It is open until {{3}}.` | quick reply `Approve`, quick reply `Refuse`, URL `Open` |
| `approval_link` | the same | URL `Open and answer` |

The URL of both is dynamic: `https://<your app>/approvals/{{1}}`.

In the Meta app, under WhatsApp > Configuration, the callback URL is `https://<your app>/webhooks/approvals/whatsapp` with
the same verify token; subscribe to the field `messages`. A Meta app has one callback URL: if yours already goes to
another route (`whatsapp-assistant`), queue `{ "from", "buttonId" }` of its messages on `approvals-whatsapp-pressed` from there.

Then ask from any workflow, as one step:

```json
{ "name": "said", "node": "workflows/approvals/ask@1", "inputs": {
  "title": "Refund R$ 900 to Rui?", "details": "Order 1042, second complaint", "expiresIn": "1d",
  "approvers": [{ "id": "ana", "name": "Ana", "whatsapp": "+5511987654321" }] } }
```

`${said.approved}` is true or false, and `${said.outcome}` says why (`approved`, `refused`, `expired`). The run sleeps in the
database while it waits. A question that wants a text or a form (`"kind": "text"`) has only the link.

WhatsApp still names many Brazilian mobiles without their 9; both forms are the same person here.

Only the people asked can answer: a press by anybody else changes nothing and is kept in the trail. The first answer
decides, and a second press gets told who answered. The link in the message answers as that person, so send it to them
and not to a group. A message that could not be sent is in the trail as `send_failed`.

Tested by `tests/approvals-whatsapp.test.ts` against a fake WhatsApp, not a real number: an approval, a refusal, an event
sent twice, somebody who was not asked, a wrong signature, a text, another button and a number WhatsApp refuses.
