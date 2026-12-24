# lemlist

Add leads to lemlist campaigns, look leads up and list campaigns through the lemlist API.

| Node | What it does | Effects |
|---|---|---|
| `lemlist/add-lead@1` | Adds a person to a campaign. One who is in it already is conflict and nothing changes, so a repeat never adds twice. `{campaignId, email, firstName?, lastName?, companyName?, jobTitle?, linkedinUrl?, phone?, icebreaker?, variables?, skipIfElsewhere?}` → `{id, contactId, campaignName}` | `lemlist.write` |
| `lemlist/find-lead@1` | Finds a person's leads by e-mail, one per campaign. `{email}` → `{leads}` | none |
| `lemlist/list-campaigns@1` | Lists the team's campaigns. `{state?, limit?, offset?}` → `{campaigns}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in lemlist's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`lemlist`, provider `lemlist`:

- `apiKey`: The API key (secret): Settings, Integrations.
- `apiBase`: Optional. Default https://api.lemlist.com/api; the tests point it at the fake.

```bash
blokctl connection add lemlist --name lemlist --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "addLead", "node": "lemlist/add-lead@1", "inputs": { "campaignId": "cam_1", "email": "ada@example.com", "firstName": "Ada", "variables": { "product": "BLOK" } }, "connect": { "lemlist": "lemlist" } }
```

```json
{ "name": "findLead", "node": "lemlist/find-lead@1", "inputs": { "email": "ada@example.com" }, "connect": { "lemlist": "lemlist" } }
```

```json
{ "name": "listCampaigns", "node": "lemlist/list-campaigns@1", "inputs": { "state": "running" }, "connect": { "lemlist": "lemlist" } }
```

## Use it

`examples/lemlist-add-lead.json` is ejected as `workflows/v1/lemlist-add-lead/lemlist-add-lead.json`: `POST /lemlist/add-lead` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.lemlist.com/api-reference) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
