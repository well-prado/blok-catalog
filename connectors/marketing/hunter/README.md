# hunter

Find a person's professional e-mail, list a company's, and check whether an address takes mail, through the Hunter API v2.

| Node | What it does | Effects |
|---|---|---|
| `hunter/find-email@1` | Finds the most likely e-mail of a person at a company's domain. `{domain, firstName, lastName}` → `{email, score, position, verification}` | none |
| `hunter/verify-email@1` | Checks whether an address takes mail. A check still running answers done false: ask again. `{email}` → `{done, verification, score}` | none |
| `hunter/search-domain@1` | Lists the e-mails Hunter knows at a company's domain, a page at a time. `{domain, department?, limit?, offset?}` → `{organization, pattern, emails, total}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Hunter's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. Hunter is the other way round on limits: its 403 `too_many_requests` is `rate_limited` and its 429 (the plan's allowance is spent) is `quota_exceeded`; a 451 (the person asked not to be processed) is `provider_rejected`.

## Connection

`hunter`, provider `hunter`:

- `apiKey`: The API key (secret), sent in the X-API-KEY header.
- `apiBase`: Optional. Default https://api.hunter.io; the tests point it at the fake.

```bash
blokctl connection add hunter --name hunter --field apiKey=<apiKey>
```

## Steps

```json
{ "name": "findEmail", "node": "hunter/find-email@1", "inputs": { "domain": "example.com", "firstName": "Ada", "lastName": "Lovelace" }, "connect": { "hunter": "hunter" } }
```

```json
{ "name": "verifyEmail", "node": "hunter/verify-email@1", "inputs": { "email": "ada@example.com" }, "connect": { "hunter": "hunter" } }
```

```json
{ "name": "searchDomain", "node": "hunter/search-domain@1", "inputs": { "domain": "example.com" }, "connect": { "hunter": "hunter" } }
```

## Use it

`examples/hunter-find-email.json` is ejected as `workflows/v1/hunter-find-email/hunter-find-email.json`: `POST /hunter/find-email` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://hunter.io/api-documentation/v2) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
