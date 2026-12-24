# clockify

Log time, list time entries and manage projects in Clockify through its REST API.

| Node | What it does | Effects |
|---|---|---|
| `clockify/log-time@1` | Creates a time entry for the key's user; without an end, it starts a timer. `{start, end?, description?, projectId?, taskId?, tagIds?, billable?}` → `{status, id?}` | `clockify.write` |
| `clockify/list-entries@1` | Lists a user's time entries. `{userId, from?, to?, projectId?, page?, limit?}` → `{entries}` | none |
| `clockify/list-projects@1` | Lists the workspace's projects. `{name?, archived?, page?, limit?}` → `{projects}` | none |
| `clockify/create-project@1` | Creates a project. `{name, clientId?, color?, billable?, public?}` → `{status, id?}` | `clockify.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Clockify's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`clockify`, provider `clockify`:

- `apiKey`: The user's API key (secret): Profile settings.
- `workspaceId`: The workspace's id.
- `apiBase`: Optional. Default https://api.clockify.me/api; the tests point it at the fake.

```bash
blokctl connection add clockify --name clockify --field apiKey=<apiKey> --field workspaceId=<workspaceId>
```

## Writing twice

Clockify takes no idempotency key. So `log-time`, `create-project` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "logTime", "node": "clockify/log-time@1", "inputs": { "start": "2026-12-24T10:00:00Z", "end": "2026-12-24T11:00:00Z", "projectId": "p1" }, "connect": { "clockify": "clockify" } }
```

```json
{ "name": "listEntries", "node": "clockify/list-entries@1", "inputs": { "userId": "u1", "from": "2026-12-01T00:00:00Z" }, "connect": { "clockify": "clockify" } }
```

```json
{ "name": "listProjects", "node": "clockify/list-projects@1", "inputs": { "archived": false }, "connect": { "clockify": "clockify" } }
```

```json
{ "name": "createProject", "node": "clockify/create-project@1", "inputs": { "name": "Site", "public": true }, "connect": { "clockify": "clockify" } }
```

## Use it

`examples/clockify-log-time.json` is ejected as `workflows/v1/clockify-log-time/clockify-log-time.json`: `POST /clockify/log-time` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.clockify.me/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
