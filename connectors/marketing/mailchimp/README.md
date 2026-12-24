# mailchimp

Add, update, tag and look up Mailchimp audience members through the Marketing API.

| Node | What it does | Effects |
|---|---|---|
| `mailchimp/upsert-member@1` | Adds an address to an audience or updates its fields. An existing member keeps the subscription status it has unless status is given. `{listId, email, statusIfNew?, status?, mergeFields?, language?}` → `{id, memberStatus}` | `mailchimp.write` |
| `mailchimp/tag-member@1` | Adds and removes a member's tags. Repeating it changes nothing. `{listId, email, add?, remove?}` → `{email}` | `mailchimp.write` |
| `mailchimp/get-member@1` | Reads a member's status, fields and tags by address. `{listId, email}` → `{id, memberStatus, mergeFields, tags}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Mailchimp's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`mailchimp`, provider `mailchimp`:

- `apiKey`: A Marketing API key; its suffix (-us21) names the data center (secret).
- `apiBase`: Optional. Default https://<dc>.api.mailchimp.com, from the key's suffix; the tests point it at the fake.

```bash
blokctl connection add mailchimp --name mailchimp --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "upsertMember", "node": "mailchimp/upsert-member@1", "inputs": { "listId": "a1", "email": "Ada@Example.com", "mergeFields": { "FNAME": "Ada" } }, "connect": { "mailchimp": "mailchimp" } }
```

```json
{ "name": "tagMember", "node": "mailchimp/tag-member@1", "inputs": { "listId": "a1", "email": "ada@example.com", "add": [ "vip" ], "remove": [ "cold" ] }, "connect": { "mailchimp": "mailchimp" } }
```

```json
{ "name": "getMember", "node": "mailchimp/get-member@1", "inputs": { "listId": "a1", "email": "ada@example.com" }, "connect": { "mailchimp": "mailchimp" } }
```

## Use it

`examples/mailchimp-upsert-member.json` is ejected as `workflows/v1/mailchimp-upsert-member/mailchimp-upsert-member.json`: `POST /mailchimp/upsert-member` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://mailchimp.com/developer/marketing/api/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
