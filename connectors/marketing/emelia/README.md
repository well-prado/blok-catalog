# emelia

Feed Emelia's e-mail and LinkedIn campaigns with contacts, start and measure them, and find and check e-mail addresses.

| Node | What it does | Effects |
|---|---|---|
| `emelia/list-lists@1` | Lists the contact lists. `{search?, page?, limit?}` → `{lists, total}` | none |
| `emelia/add-contact@1` | Adds a contact to a list, or changes the one it already has; a running campaign of the list writes to them. Safe to repeat. `{listId, email?, firstName?, lastName?, linkedinUrl?, phone?, jobTitle?, company?, fields?}` → `{leadId, updated}` | `emelia.write` |
| `emelia/list-contacts@1` | Lists a list's contacts, or finds one by e-mail. `{listId, email?, search?, page?, limit?}` → `{contacts, total}` | none |
| `emelia/list-campaigns@1` | Lists the multichannel campaigns. `{archived?}` → `{campaigns}` | none |
| `emelia/add-to-campaign@1` | Puts a contact straight in a campaign, which then writes to them. `{campaignId, email?, firstName?, lastName?, linkedinUrl?, phone?}` → `{status, contactId?}` | `emelia.write` |
| `emelia/start-campaign@1` | Starts a campaign, or goes on with a paused one. One already running is a conflict. `{campaignId}` → `{status}` | `emelia.write` |
| `emelia/pause-campaign@1` | Pauses a campaign. `{campaignId}` → `{status}` | `emelia.write` |
| `emelia/get-campaign-stats@1` | Reads how a campaign is doing. `{campaignId, from?, to?}` → `{contacts, contacted, sent, opened, clicked, replied, bounced, unsubscribed, invited, accepted}` | none |
| `emelia/find-email@1` | Starts a search for somebody's work e-mail: a credit, given back when nothing is found. `{name, company, country, website?}` → `{status, jobId?}` | `emelia.credits` |
| `emelia/verify-email@1` | Starts the check of an e-mail address: a quarter of a credit. `{email}` → `{status, jobId?}` | `emelia.credits` |
| `emelia/get-email@1` | Reads what emelia/find-email@1 found. Ask again while state is running. `{jobId}` → `{state, email, qualification}` | none |
| `emelia/get-verification@1` | Reads what emelia/verify-email@1 found. Ask again while state is running. `{jobId}` → `{state, email, qualification}` | none |
| `emelia/block-email@1` | Never writes to an address, or a whole domain, again. `{email}` → `{status}` | `emelia.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Emelia's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. Emelia answers a call over the plan's limit per minute with HTTP 500, and says so in its errors page: it is `upstream_unavailable`, and BLOK tries again.

## Connection

`emelia`, provider `emelia`:

- `apiKey`: The API key (secret): Settings > API & Webhooks. It reaches the whole account.
- `apiBase`: Optional. Default https://api.emelia.io; the tests point it at the fake.

```bash
blokctl connection add emelia --name emelia --field apiKey=<apiKey>
```

## Writing twice

Emelia takes no idempotency key. So `add-to-campaign`, `find-email`, `verify-email` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_added"}` or `{"status": "maybe_started"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "listLists", "node": "emelia/list-lists@1", "inputs": { "search": "CTOs" }, "connect": { "emelia": "emelia" } }
```

```json
{ "name": "addContact", "node": "emelia/add-contact@1", "inputs": { "listId": "66f1c0ffee5a7d3b2c4e8a10", "email": "ana@example.com", "company": "Acme", "fields": { "plan": "pro" } }, "connect": { "emelia": "emelia" } }
```

```json
{ "name": "listContacts", "node": "emelia/list-contacts@1", "inputs": { "listId": "66f1c0ffee5a7d3b2c4e8a10", "email": "ana@example.com" }, "connect": { "emelia": "emelia" } }
```

```json
{ "name": "listCampaigns", "node": "emelia/list-campaigns@1", "inputs": {}, "connect": { "emelia": "emelia" } }
```

```json
{ "name": "addToCampaign", "node": "emelia/add-to-campaign@1", "inputs": { "campaignId": "66f1c0ffee5a7d3b2c4e8a10", "email": "ana@example.com" }, "connect": { "emelia": "emelia" } }
```

```json
{ "name": "startCampaign", "node": "emelia/start-campaign@1", "inputs": { "campaignId": "66f1c0ffee5a7d3b2c4e8a10" }, "connect": { "emelia": "emelia" } }
```

```json
{ "name": "pauseCampaign", "node": "emelia/pause-campaign@1", "inputs": { "campaignId": "66f1c0ffee5a7d3b2c4e8a10" }, "connect": { "emelia": "emelia" } }
```

```json
{ "name": "getCampaignStats", "node": "emelia/get-campaign-stats@1", "inputs": { "campaignId": "66f1c0ffee5a7d3b2c4e8a10" }, "connect": { "emelia": "emelia" } }
```

```json
{ "name": "findEmail", "node": "emelia/find-email@1", "inputs": { "name": "John Doe", "company": "Acme", "country": "France" }, "connect": { "emelia": "emelia" } }
```

```json
{ "name": "verifyEmail", "node": "emelia/verify-email@1", "inputs": { "email": "john@acme.com" }, "connect": { "emelia": "emelia" } }
```

```json
{ "name": "getEmail", "node": "emelia/get-email@1", "inputs": { "jobId": "j1" }, "connect": { "emelia": "emelia" } }
```

```json
{ "name": "getVerification", "node": "emelia/get-verification@1", "inputs": { "jobId": "j1" }, "connect": { "emelia": "emelia" } }
```

```json
{ "name": "blockEmail", "node": "emelia/block-email@1", "inputs": { "email": "example.com" }, "connect": { "emelia": "emelia" } }
```

## Use it

`examples/emelia-list-lists.json` is ejected as `workflows/v1/emelia-list-lists/emelia-list-lists.json`: `POST /emelia/list-lists` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.emelia.io/docs) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
