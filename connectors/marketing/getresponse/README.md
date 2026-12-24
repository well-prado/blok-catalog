# getresponse

Add contacts to GetResponse lists, change them and find them.

| Node | What it does | Effects |
|---|---|---|
| `getresponse/add-contact@1` | Adds somebody to a list; an address the list already has is a conflict. GetResponse queues it: the contact shows up a little later. `{email, campaignId, name?, dayOfCycle?, tagIds?, customFields?, ip?}` → `{queued}` | `getresponse.write` |
| `getresponse/find-contacts@1` | Finds contacts by address, name or list. `{email?, exact?, name?, campaignId?, limit?, page?}` → `{contacts}` | none |
| `getresponse/list-campaigns@1` | Lists the contact lists. `{name?, limit?}` → `{campaigns}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in GetResponse's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`getresponse`, provider `getresponse`:

- `apiKey`: An API key (secret): Tools, Integrations and API.
- `apiBase`: Optional. Default https://api.getresponse.com/v3; GetResponse MAX has https://api3.getresponse360.com/v3 and https://api3.getresponse360.pl/v3.

```bash
blokctl connection add getresponse --name getresponse --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "addContact", "node": "getresponse/add-contact@1", "inputs": { "email": "ada@example.com", "campaignId": "C1", "name": "Ada", "tagIds": [ "t1" ] }, "connect": { "getresponse": "getresponse" } }
```

```json
{ "name": "findContacts", "node": "getresponse/find-contacts@1", "inputs": { "email": "ada@example.com", "exact": true }, "connect": { "getresponse": "getresponse" } }
```

```json
{ "name": "listCampaigns", "node": "getresponse/list-campaigns@1", "inputs": { "name": "news" }, "connect": { "getresponse": "getresponse" } }
```

## Use it

`examples/getresponse-add-contact.json` is ejected as `workflows/v1/getresponse-add-contact/getresponse-add-contact.json`: `POST /getresponse/add-contact` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://apireference.getresponse.com) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
