# sendy

Subscribe and unsubscribe people on your own Sendy, and create or send campaigns.

| Node | What it does | Effects |
|---|---|---|
| `sendy/subscribe@1` | Adds somebody to a list, or updates them; who is already subscribed is fine. `{listId, email, name?, country?, ip?, consent?, skipConfirmation?, fields?}` → `{status}` | `sendy.write` |
| `sendy/unsubscribe@1` | Takes somebody off a list; they stay in it as unsubscribed. `{listId, email}` → `{unsubscribed}` | `sendy.write` |
| `sendy/create-campaign@1` | Writes a campaign as a draft of a brand, or sends it to lists right away. `{fromName, fromEmail, replyTo?, subject, html, text?, title?, brandId?, sendToLists?}` → `{status}` | `sendy.campaign` |

Errors are the catalog's common codes (STANDARD.md), the message in Sendy's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. Sendy answers every refusal with HTTP 200 and a line of text: the line picks the common code.

## Connection

`sendy`, provider `sendy`:

- `url`: Your Sendy's address: https://news.example.com.
- `apiKey`: The API key (secret): Settings.

```bash
blokctl connection add sendy --name sendy --field url=<url> --field apiKey=<apiKey>
```

## Writing twice

Sendy takes no idempotency key. So `create-campaign` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "subscribe", "node": "sendy/subscribe@1", "inputs": { "listId": "L1", "email": "ada@example.com", "name": "Ada" }, "connect": { "sendy": "sendy" } }
```

```json
{ "name": "unsubscribe", "node": "sendy/unsubscribe@1", "inputs": { "listId": "L1", "email": "ada@example.com" }, "connect": { "sendy": "sendy" } }
```

```json
{ "name": "createCampaign", "node": "sendy/create-campaign@1", "inputs": { "fromName": "Acme", "fromEmail": "news@example.com", "subject": "News", "html": "<p>Hi</p>", "brandId": "1" }, "connect": { "sendy": "sendy" } }
```

## Use it

`examples/sendy-subscribe.json` is ejected as `workflows/v1/sendy-subscribe/sendy-subscribe.json`: `POST /sendy/subscribe` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://sendy.co/api) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
