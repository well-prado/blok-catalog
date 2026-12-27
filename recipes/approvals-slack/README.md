# approvals-slack

A workflow asks people on Slack and waits for the answer, with [`@blok/approvals`](https://github.com/well-prado/blok/blob/main/docs/guides/approvals.md).

| Workflow | What it does |
|---|---|
| queue `approvals-slack` | One person, one direct message: Approve, Refuse and a link to the question's page |
| `POST /webhooks/approvals/slack` | Slack's call when a button is pressed: checks the signature (401 otherwise) and queues the press |
| queue `approvals-slack-pressed` | Takes the answer, wakes the run that waits and writes the outcome in place of the buttons |

```bash
blokctl add recipe approvals-slack     # also adds the slack connector, @blok/approvals and @blok/mail
blokctl connection add slack --name slack --field botToken=<xoxb-...> --field signingSecret=<Signing Secret>
BLOK_PUBLIC_APP_URL=https://<your app> blokctl serve --workers
```

In the Slack app, give the bot the scope `chat:write`, and under Interactivity & Shortcuts turn it on with the request URL
`https://<your app>/webhooks/approvals/slack`. An app has one such URL: if yours already goes somewhere else, queue the
`block_actions` whose `block_id` is `blok_approvals` on `approvals-slack-pressed` from there.

Then ask from any workflow, as one step:

```json
{ "name": "said", "node": "workflows/approvals/ask@1", "inputs": {
  "title": "Refund R$ 900 to Rui?", "details": "Order 1042, second complaint", "expiresIn": "1d",
  "approvers": [{ "id": "ana", "name": "Ana", "slack": "U0123ABCD" }] } }
```

`${said.approved}` is true or false, and `${said.outcome}` says why (`approved`, `refused`, `expired`). The run sleeps in the
database while it waits. A question that wants a text or a form (`"kind": "text"`) has only the link.

`slack` is the person's member id (their profile, Copy member ID), or the id of a channel (`C...`) to ask everybody in it:
then anybody there may press, and the trail keeps who did (from BLOK beta.44; before it only the link of such a message works).

Only the people asked can answer: a press by anybody else changes nothing and is kept in the trail. The first answer
decides, and a second press gets told who answered. The link in the message answers as that person, so send it to them
and not to a group, unless the group is who you ask. A message that could not be sent is in the trail as `send_failed`.

Tested by `tests/approvals-slack.test.ts` against a fake Slack, not a real workspace: an approval, a refusal, a second
press, somebody who was not asked, a wrong signature, another app's button and a person Slack does not know.
