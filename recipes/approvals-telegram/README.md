# approvals-telegram

A workflow asks people on Telegram and waits for the answer, with [`@blok/approvals`](https://github.com/well-prado/blok/blob/main/docs/guides/approvals.md).

| Workflow | What it does |
|---|---|
| queue `approvals-telegram` | One person, one message: Approve, Refuse and a link to the question's page |
| `POST /webhooks/approvals/telegram` | Telegram's updates: checks the secret token (401 otherwise) and queues each pressed button once |
| queue `approvals-telegram-pressed` | Takes the answer, wakes the run that waits, tells the person and writes the outcome in place of the buttons |

```bash
blokctl add recipe approvals-telegram     # also adds the telegram connector, @blok/approvals and @blok/mail
blokctl connection add telegram --name telegram --field token=<the bot's token> --field webhookSecret=<a long random text>
BLOK_PUBLIC_APP_URL=https://<your app> blokctl serve --workers
```

Then point the bot at the app, once. `secret_token` is the connection's `webhookSecret` (letters, digits, `_` and `-`):

```bash
curl "https://api.telegram.org/bot<token>/setWebhook" -H 'content-type: application/json' -d '{
  "url": "https://<your app>/webhooks/approvals/telegram",
  "secret_token": "<webhookSecret>",
  "allowed_updates": ["callback_query"]
}'
```

A bot has one webhook. If yours already goes to another route (`telegram-assistant`), queue the `callback_query` of its
updates on `approvals-telegram-pressed` from there, or use a second bot.

Then ask from any workflow, as one step:

```json
{ "name": "said", "node": "workflows/approvals/ask@1", "inputs": {
  "title": "Refund R$ 900 to Rui?", "details": "Order 1042, second complaint", "expiresIn": "1d",
  "approvers": [{ "id": "ana", "name": "Ana", "telegram": "123456789" }] } }
```

`${said.approved}` is true or false, and `${said.outcome}` says why (`approved`, `refused`, `expired`). The run sleeps in the
database while it waits. A question that wants a text or a form (`"kind": "text"`) has only the link.

`telegram` is the person's numeric id. A bot cannot write first: they press Start on it once.

Only the people asked can answer: a press by anybody else changes nothing and is kept in the trail. The first answer
decides, and a second press gets told who answered. The link in the message answers as that person, so send it to them
and not to a group, unless you give the group's chat id on purpose: then anybody in it may press (from BLOK beta.43). A message that could not be sent is in the trail as `send_failed`.

Tested by `tests/approvals-telegram.test.ts` against a fake Telegram, not a real bot: an approval, a refusal, an update
sent twice, somebody who was not asked, a wrong secret, a button of another message and a person who blocked the bot.
