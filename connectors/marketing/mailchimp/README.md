# mailchimp

Add, update, tag and look up Mailchimp audience members through the Marketing API.

| Node | What it does | Effects |
|---|---|---|
| `mailchimp/upsert-member@1` | Adds an address to an audience or updates its fields. An existing member keeps the subscription status it has unless status is given. `{listId, email, statusIfNew?, status?, mergeFields?, language?}` → `{id, memberStatus}` | `mailchimp.write` |
| `mailchimp/tag-member@1` | Adds and removes a member's tags. Repeating it changes nothing. `{listId, email, add?, remove?}` → `{email}` | `mailchimp.write` |
| `mailchimp/get-member@1` | Reads a member's status, fields and tags by address. `{listId, email}` → `{id, memberStatus, mergeFields, tags}` | none |
| `mailchimp/remove-member@1` | Archives a person in an audience, keeping their history, or erases them for good. `{listId, email, forever?}` → `{deleted}` | `mailchimp.delete` |
| `mailchimp/list-audiences@1` | Lists the audiences (lists), with how many people are in each. `{}` → `{audiences}` | none |
| `mailchimp/create-campaign@1` | Writes an email campaign for an audience, ready to look at and to send. `{listId, subject, fromName, replyTo, html, previewText?, title?, segmentId?}` → `{status, campaignId?, archiveUrl?}` | `mailchimp.write` |
| `mailchimp/send-campaign@1` | Sends a campaign now or at a time, or only a test to a few addresses. `{campaignId, at?, testTo?}` → `{status}` | `mailchimp.send` |
| `mailchimp/get-report@1` | Reads how a sent campaign did: opens, clicks, bounces and people who left. `{campaignId}` → `{sent, opens, openRate, clicks, clickRate, unsubscribed, bounces, abuseReports, sentAt}` | none |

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

## More steps

Mailchimp does not sign its webhooks: put a long random word in the address you give it, and check it in the route.

```json
{ "name": "removeMember", "node": "mailchimp/remove-member@1", "inputs": { "listId": "l1", "email": "ana@example.com" }, "connect": { "mailchimp": "mailchimp" } }
```

```json
{ "name": "listAudiences", "node": "mailchimp/list-audiences@1", "inputs": {}, "connect": { "mailchimp": "mailchimp" } }
```

```json
{ "name": "createCampaign", "node": "mailchimp/create-campaign@1", "inputs": { "listId": "l1", "subject": "News", "fromName": "Blok", "replyTo": "hi@example.com", "html": "<p>Hi</p>" }, "connect": { "mailchimp": "mailchimp" } }
```

```json
{ "name": "sendCampaign", "node": "mailchimp/send-campaign@1", "inputs": { "campaignId": "k1" }, "connect": { "mailchimp": "mailchimp" } }
```

```json
{ "name": "getReport", "node": "mailchimp/get-report@1", "inputs": { "campaignId": "k1" }, "connect": { "mailchimp": "mailchimp" } }
```

## Changelog

- 0.2.0: `mailchimp/remove-member@1`, `mailchimp/list-audiences@1`, `mailchimp/create-campaign@1`, `mailchimp/send-campaign@1` and `mailchimp/get-report@1`.
- 0.1.0: first release.
