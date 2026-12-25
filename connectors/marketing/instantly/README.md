# instantly

Cold e-mail with Instantly: put leads in campaigns, start and pause them, read replies and answer them, check addresses and see the numbers.

| Node | What it does | Effects |
|---|---|---|
| `instantly/add-leads@1` | Puts up to 1,000 leads in a campaign or a list. One already there is not added again. `{campaignId?, listId?, leads, skipIfInWorkspace?}` → `{added, duplicated, blocked, invalid, skipped}` | `instantly.write` |
| `instantly/list-leads@1` | Lists leads, of a campaign or a list, or those a word finds. `{campaignId?, listId?, search?, after?, limit?}` → `{leads, next}` | none |
| `instantly/update-lead@1` | Changes the fields given of a lead. `{leadId, firstName?, lastName?, company?, title?, phone?, website?, personalization?, variables?, interest?}` → `{lead}` | `instantly.write` |
| `instantly/delete-lead@1` | Deletes a lead: no more e-mails go to it from its campaign. `{leadId}` → `{deleted}` | `instantly.write` |
| `instantly/list-campaigns@1` | Lists the campaigns. `{search?, after?, limit?}` → `{campaigns, next}` | none |
| `instantly/set-campaign@1` | Starts or pauses a campaign. A started one writes to its leads. `{campaignId, running}` → `{state}` | `instantly.campaign` |
| `instantly/get-campaign-numbers@1` | Answers what the campaigns did: leads, e-mails, opens, replies, bounces. `{campaignId?, from?, to?}` → `{campaigns}` | none |
| `instantly/list-emails@1` | Lists the e-mails sent and received, newest first. `{campaignId?, leadEmail?, type?, unread?, after?, limit?}` → `{emails, next}` | none |
| `instantly/reply-email@1` | Answers an e-mail in its thread. `{emailId, mailbox, subject, text?, html?, cc?}` → `{status, id?}` | `email.send` |
| `instantly/verify-email@1` | Checks that an address receives mail. Spends a credit; one still pending is read by asking again with check. `{email, check?}` → `{state, catchAll}` | `instantly.credits` |

Errors are the catalog's common codes (STANDARD.md), the message in Instantly's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`instantly`, provider `instantly`:

- `apiKey`: An API v2 key (secret), from Settings > Integrations > API Keys; its scopes say which nodes it may call.
- `apiBase`: Optional. Default https://api.instantly.ai; the tests point it at the fake.

```bash
blokctl connection add instantly --name instantly --field apiKey=<apiKey>
```

Mind who you write to: cold e-mail needs a lawful reason and a way out (LGPD, GDPR, CAN-SPAM).

## Writing twice

Instantly takes no idempotency key. So `reply-email` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_sent"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "addLeads", "node": "instantly/add-leads@1", "inputs": { "campaignId": "cp1", "leads": [ { "email": "ana@example.com", "firstName": "Ana", "variables": { "city": "Campinas" } } ] }, "connect": { "instantly": "instantly" } }
```

```json
{ "name": "listLeads", "node": "instantly/list-leads@1", "inputs": { "campaignId": "cp1", "limit": 1 }, "connect": { "instantly": "instantly" } }
```

```json
{ "name": "updateLead", "node": "instantly/update-lead@1", "inputs": { "leadId": "l1", "interest": 1 }, "connect": { "instantly": "instantly" } }
```

```json
{ "name": "deleteLead", "node": "instantly/delete-lead@1", "inputs": { "leadId": "l1" }, "connect": { "instantly": "instantly" } }
```

```json
{ "name": "listCampaigns", "node": "instantly/list-campaigns@1", "inputs": { "search": "Novos" }, "connect": { "instantly": "instantly" } }
```

```json
{ "name": "setCampaign", "node": "instantly/set-campaign@1", "inputs": { "campaignId": "cp1", "running": false }, "connect": { "instantly": "instantly" } }
```

```json
{ "name": "getCampaignNumbers", "node": "instantly/get-campaign-numbers@1", "inputs": { "campaignId": "cp1", "from": "2026-01-01" }, "connect": { "instantly": "instantly" } }
```

```json
{ "name": "listEmails", "node": "instantly/list-emails@1", "inputs": { "type": "received", "unread": true }, "connect": { "instantly": "instantly" } }
```

```json
{ "name": "replyEmail", "node": "instantly/reply-email@1", "inputs": { "emailId": "e1", "mailbox": "eu@loja.com", "subject": "Re: Oi", "html": "Olá<br/>" }, "connect": { "instantly": "instantly" } }
```

```json
{ "name": "verifyEmail", "node": "instantly/verify-email@1", "inputs": { "email": "ana@example.com" }, "connect": { "instantly": "instantly" } }
```

## Use it

`examples/instantly-add-leads.json` is ejected as `workflows/v1/instantly-add-leads/instantly-add-leads.json`: `POST /instantly/add-leads` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.instantly.ai/api/v2) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
