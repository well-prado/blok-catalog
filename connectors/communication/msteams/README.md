# msteams

Posts a message into a Microsoft Teams channel through the channel's webhook URL: a **Teams Workflows** webhook (the
"Post to a channel when a webhook request is received" template; answers `202`) or a legacy **incoming webhook**
(Office 365 connector, `…/webhookb2/…`; answers `200 "1"`). Microsoft is retiring the connectors: use Workflows for
new channels. Both take the same message, so the node sends one shape to either.

| Node | Implements | What it does | Effects |
|---|---|---|---|
| `msteams/webhook-send@1` | `chat/post@1` | `{text, blocks?, card?, channel?, threadId?}` → `{status: "sent", provider: "msteams", id}` | `msteams.send` |

The message is `{type: "message", attachments: [{contentType: "application/vnd.microsoft.card.adaptive", content}]}`
where `content` is an Adaptive Card 1.4 with one `TextBlock` of `text` (markdown, wrapped); or `blocks` (Adaptive
Card body elements: `TextBlock`, `FactSet`, `ColumnSet`, …) as its body with `text` as `fallbackText`; or `card`, a
whole Adaptive Card sent as it is (for `actions`, another version, …).

- `channel` is accepted for `chat/post@1` callers and ignored: the webhook URL picks the channel.
- `threadId` is refused (`invalid_input`): a webhook cannot reply in a thread.
- Teams answers no message id: `id` is the step key (`ctx.stepKey`; a fresh uuid outside a run), a local reference.

Errors: `unauthorized` (no `webhookUrl`, 401: a wrong `sig`), `invalid_input` (a `webhookUrl` that is not https
outside loopback, `threadId`, 400/413/422), `forbidden` (403), `not_found` (404/410: a deleted flow or webhook),
`rate_limited` (429, or a legacy webhook's 200 that carries Teams' `HTTP error 429`), `provider_rejected` (another
4xx, or a legacy webhook's 200 with any other failure text), `upstream_unavailable` (5xx, a dropped or refused
connection), `timeout` (no answer in 10 s; not retryable). `rate_limited` and `upstream_unavailable` are retryable.

## Connection

`msteams`, provider `msteams`:

- `webhookUrl`: the channel's webhook URL. It is a secret (a Workflows URL carries `sig=`; an incoming webhook's path
  is its key), so it never appears in an error.

```bash
blokctl connection add msteams --name msteams --field webhookUrl='https://…/workflows/…/triggers/manual/paths/invoke?…&sig=…'
```

## Sending twice

A Teams webhook takes no idempotency key. The node posts only when `ctx.stepStarts` is 1 (or null outside a run). A
step that has started before posts nothing and answers `{"status": "maybe_sent", "provider": "msteams", "id": "<step key>"}`.

## Use it

`examples/msteams-notify.json`: `POST /teams/notify` for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` serves both kinds of URL (`fake.workflowUrl`, `fake.legacyUrl`): it checks the message shape and the
Workflows `sig`, answers 202 or 200 `"1"`, a 404 for an unknown flow, and keeps the cards it received in
`fake.posted`. A test scripts 400, 403, 413, 429, a legacy 200 with failure text, a 5xx or a dropped connection.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints both webhook URLs
```

## Example step

From `examples/msteams-notify.json`:

```json
{
  "name": "notify",
  "node": "msteams/webhook-send@1",
  "inputs": {
    "text": "${request.body.text}"
  },
  "connect": {
    "msteams": "msteams"
  }
}
```

## Changelog

- 0.1.0 (2026-12-20): first version, with `msteams/webhook-send@1` (Plane CAT-20).
