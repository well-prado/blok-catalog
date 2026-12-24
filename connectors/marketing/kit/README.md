# kit

Add Kit (formerly ConvertKit) subscribers and tag them.

| Node | What it does | Effects |
|---|---|---|
| `kit/upsert-subscriber@1` | Adds a subscriber, or updates the one with that address. `{email, firstName?, fields?, status?}` → `{id, email, status}` | `kit.write` |
| `kit/tag-subscriber@1` | Tags a subscriber who exists, by address; repeating it changes nothing. `{tagId, email}` → `{id}` | `kit.write` |
| `kit/list-tags@1` | Lists the tags, a page at a time. `{limit?, after?}` → `{tags, after}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Kit's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`kit`, provider `kit`:

- `apiKey`: A v4 API key (secret): Developer settings.
- `apiBase`: Optional. Default https://api.kit.com; the tests point it at the fake.

```bash
blokctl connection add kit --name kit --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "upsertSubscriber", "node": "kit/upsert-subscriber@1", "inputs": { "email": "ada@example.com", "firstName": "Ada" }, "connect": { "kit": "kit" } }
```

```json
{ "name": "tagSubscriber", "node": "kit/tag-subscriber@1", "inputs": { "tagId": "3", "email": "ada@example.com" }, "connect": { "kit": "kit" } }
```

```json
{ "name": "listTags", "node": "kit/list-tags@1", "inputs": {}, "connect": { "kit": "kit" } }
```

## Use it

`examples/kit-upsert-subscriber.json` is ejected as `workflows/v1/kit-upsert-subscriber/kit-upsert-subscriber.json`: `POST /kit/upsert-subscriber` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.kit.com) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
