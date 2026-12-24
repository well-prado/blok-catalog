# bamboohr

Read the BambooHR directory, add employees and handle time off.

| Node | What it does | Effects |
|---|---|---|
| `bamboohr/list-employees@1` | Reads the company's directory. `{}` → `{employees}` | none |
| `bamboohr/create-employee@1` | Adds an employee. `{firstName, lastName, workEmail?, jobTitle?, department?, hireDate?}` → `{status, id?}` | `bamboohr.write` |
| `bamboohr/list-time-off@1` | Lists the time off requests between two days. `{start, end, status?, employeeId?}` → `{requests}` | none |
| `bamboohr/request-time-off@1` | Asks for time off for an employee. `{employeeId, start, end, timeOffTypeId, approved?, note?}` → `{status, id?}` | `bamboohr.write` |

Errors are the catalog's common codes (STANDARD.md), the message in BambooHR's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`bamboohr`, provider `bamboohr`:

- `companyDomain`: The subdomain: acme for acme.bamboohr.com.
- `apiKey`: The API key of the user who acts (secret): it sees what they may see.
- `apiBase`: Optional. Default https://<companyDomain>.bamboohr.com; the tests point it at the fake.

```bash
blokctl connection add bamboohr --name bamboohr --field companyDomain=<companyDomain> --field apiKey=<apiKey>
```

## Writing twice

BambooHR takes no idempotency key. So `create-employee`, `request-time-off` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "listEmployees", "node": "bamboohr/list-employees@1", "inputs": {}, "connect": { "bamboohr": "bamboohr" } }
```

```json
{ "name": "createEmployee", "node": "bamboohr/create-employee@1", "inputs": { "firstName": "Ada", "lastName": "Lovelace" }, "connect": { "bamboohr": "bamboohr" } }
```

```json
{ "name": "listTimeOff", "node": "bamboohr/list-time-off@1", "inputs": { "start": "2026-01-01", "end": "2026-01-31", "status": "approved" }, "connect": { "bamboohr": "bamboohr" } }
```

```json
{ "name": "requestTimeOff", "node": "bamboohr/request-time-off@1", "inputs": { "employeeId": "4", "start": "2026-01-05", "end": "2026-01-06", "timeOffTypeId": "78" }, "connect": { "bamboohr": "bamboohr" } }
```

## Use it

`examples/bamboohr-list-employees.json` is ejected as `workflows/v1/bamboohr-list-employees/bamboohr-list-employees.json`: `POST /bamboohr/list-employees` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://documentation.bamboohr.com/reference) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
