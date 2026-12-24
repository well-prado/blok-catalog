# mailerlite

Add and update MailerLite subscribers and put them in groups.

| Node | What it does | Effects |
|---|---|---|
| `mailerlite/upsert-subscriber@1` | Adds a subscriber, or updates the one with that address: what is left out stays as it was. `{email, fields?, groups?, status?}` → `{id, email, status}` | `mailerlite.write` |
| `mailerlite/get-subscriber@1` | Reads a subscriber by id or address. `{subscriber}` → `{id, email, status, fields, groups}` | none |
| `mailerlite/list-groups@1` | Lists the groups, by name. `{name?, limit?, page?}` → `{groups}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in MailerLite's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`mailerlite`, provider `mailerlite`:

- `apiKey`: An API token (secret): Integrations, MailerLite API.
- `apiBase`: Optional. Default https://connect.mailerlite.com/api; the tests point it at the fake.

```bash
blokctl connection add mailerlite --name mailerlite --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "upsertSubscriber", "node": "mailerlite/upsert-subscriber@1", "inputs": { "email": "ada@example.com", "fields": { "name": "Ada" }, "groups": [ "1" ] }, "connect": { "mailerlite": "mailerlite" } }
```

```json
{ "name": "getSubscriber", "node": "mailerlite/get-subscriber@1", "inputs": { "subscriber": "ada@example.com" }, "connect": { "mailerlite": "mailerlite" } }
```

```json
{ "name": "listGroups", "node": "mailerlite/list-groups@1", "inputs": { "name": "news" }, "connect": { "mailerlite": "mailerlite" } }
```

## Use it

`examples/mailerlite-upsert-subscriber.json` is ejected as `workflows/v1/mailerlite-upsert-subscriber/mailerlite-upsert-subscriber.json`: `POST /mailerlite/upsert-subscriber` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.mailerlite.com) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
