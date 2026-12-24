# tapfiliate

Credit affiliates for sales and sign-ups in Tapfiliate, and find affiliates.

| Node | What it does | Effects |
|---|---|---|
| `tapfiliate/track-conversion@1` | Records a sale and the commission it earns the affiliate. `{externalId, amount, currency?, referralCode?, clickId?, coupon?, trackingId?, customerId?, commissionType?}` → `{status, id?, affiliateId?, commission?}` | `tapfiliate.write` |
| `tapfiliate/create-customer@1` | Records who an affiliate brought, so that later sales credit them; no commission yet. `{customerId, referralCode?, clickId?, coupon?, trackingId?, trial?}` → `{id, affiliateId}` | `tapfiliate.write` |
| `tapfiliate/find-affiliates@1` | Finds affiliates by address or referral code; without either, the newest 25. `{email?, referralCode?, page?}` → `{affiliates}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Tapfiliate's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`tapfiliate`, provider `tapfiliate`:

- `apiKey`: The API key (secret): account settings.
- `apiBase`: Optional. Default https://api.tapfiliate.com/1.6; the tests point it at the fake.

```bash
blokctl connection add tapfiliate --name tapfiliate --field apiKey=<apiKey>
```

## Writing twice

Tapfiliate takes no idempotency key. So `track-conversion` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_recorded"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "trackConversion", "node": "tapfiliate/track-conversion@1", "inputs": { "externalId": "o1", "amount": 100, "referralCode": "ada" }, "connect": { "tapfiliate": "tapfiliate" } }
```

```json
{ "name": "createCustomer", "node": "tapfiliate/create-customer@1", "inputs": { "customerId": "u1", "referralCode": "ada" }, "connect": { "tapfiliate": "tapfiliate" } }
```

```json
{ "name": "findAffiliates", "node": "tapfiliate/find-affiliates@1", "inputs": { "email": "ada@example.com" }, "connect": { "tapfiliate": "tapfiliate" } }
```

## Use it

`examples/tapfiliate-track-conversion.json` is ejected as `workflows/v1/tapfiliate-track-conversion/tapfiliate-track-conversion.json`: `POST /tapfiliate/track-conversion` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.tapfiliate.com) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
