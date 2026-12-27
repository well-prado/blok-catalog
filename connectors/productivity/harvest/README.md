# harvest

Track time in Harvest and list its projects and entries.

| Node | What it does | Effects |
|---|---|---|
| `harvest/create-time-entry@1` | Writes down hours spent on a project's task. `{projectId, taskId, date, hours, notes?, userId?}` → `{status, entry?}` | `harvest.write` |
| `harvest/list-time-entries@1` | Lists time entries, the newest first, a page at a time. `{from?, to?, projectId?, userId?, limit?, page?}` → `{entries, total, more}` | none |
| `harvest/list-projects@1` | Lists the projects, a page at a time. `{active?, limit?, page?}` → `{projects, more}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Harvest's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`harvest`, provider `harvest`:

- `accessToken`: A personal access token (secret).
- `accountId`: The account id shown with it. A connected account has it from the account the person picks.
- `userAgent`: What your app calls itself, with an address: MyApp (me@example.com). Harvest refuses calls without one.
- `apiBase`: Optional. Default https://api.harvestapp.com/v2; the tests point it at the fake.

```bash
blokctl connection add harvest --name harvest --field accessToken=<accessToken> --field accountId=<accountId> --field userAgent=<userAgent>
```

## Writing twice

Harvest takes no idempotency key. So `create-time-entry` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createTimeEntry", "node": "harvest/create-time-entry@1", "inputs": { "projectId": 2, "taskId": 3, "date": "2026-01-05", "hours": 1.5, "notes": "Docs" }, "connect": { "harvest": "harvest" } }
```

```json
{ "name": "listTimeEntries", "node": "harvest/list-time-entries@1", "inputs": { "from": "2026-01-01" }, "connect": { "harvest": "harvest" } }
```

```json
{ "name": "listProjects", "node": "harvest/list-projects@1", "inputs": { "active": true }, "connect": { "harvest": "harvest" } }
```

## Use it

`examples/harvest-create-time-entry.json` is ejected as `workflows/v1/harvest-create-time-entry/harvest-create-time-entry.json`: `POST /harvest/create-time-entry` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://help.getharvest.com/api-v2/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add harvest --name harvest-app --field clientId=... --field clientSecret=...
blokctl connection connect harvest --connector harvest
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. With more than one Harvest account, BLOK shows a page to pick one, and its
`accountId` goes with the token (BLOK 3.0.0-beta.43 on). Put `userAgent`, the name of your app, in an ordinary connection
with the account's name: `blokctl connection add harvest --name harvest --field userAgent="MyApp (me@example.com)"`. Harvest
has no scopes to ask for: the app's own settings say what it may see.

## Changelog

- 0.2.0 (Plane CAT-112): the person picks the account when they sign in, and nobody types its `accountId`.
- 0.1.2: `blokctl connection connect` signs in and renews the token (Plane CAT-105).
- 0.1.0: first release.
