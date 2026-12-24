# asana

Create, update, list and comment on Asana tasks through the Asana REST API.

| Node | What it does | Effects |
|---|---|---|
| `asana/create-task@1` | Creates a task in a project, or in a workspace. `{name, projectId?, workspaceId?, notes?, assignee?, dueOn?, customFields?}` → `{status, id?, url?}` | `asana.write` |
| `asana/update-task@1` | Changes a task, or completes it. Repeating it writes the same values again. `{taskId, name?, notes?, assignee?, dueOn?, completed?, customFields?}` → `{id, completed}` | `asana.write` |
| `asana/list-tasks@1` | Lists a project's tasks, a page at a time. `{projectId, onlyOpen?, limit?, offset?}` → `{tasks, offset}` | none |
| `asana/add-comment@1` | Comments on a task. `{taskId, text}` → `{status, id?}` | `asana.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Asana's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. `provider_rejected` also covers Asana's 402 (the feature is not in the workspace's plan).

## Connection

`asana`, provider `asana`:

- `token`: A personal access token or an OAuth access token (secret).
- `apiBase`: Optional. Default https://app.asana.com/api/1.0; the tests point it at the fake.

```bash
blokctl connection add asana --name asana --field token=<token>
```

## Writing twice

Asana takes no idempotency key. So `create-task`, `add-comment` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "createTask", "node": "asana/create-task@1", "inputs": { "name": "Call Ada", "projectId": "55", "dueOn": "2027-01-10" }, "connect": { "asana": "asana" } }
```

```json
{ "name": "updateTask", "node": "asana/update-task@1", "inputs": { "taskId": "120", "completed": true }, "connect": { "asana": "asana" } }
```

```json
{ "name": "listTasks", "node": "asana/list-tasks@1", "inputs": { "projectId": "55", "onlyOpen": true }, "connect": { "asana": "asana" } }
```

```json
{ "name": "addComment", "node": "asana/add-comment@1", "inputs": { "taskId": "120", "text": "Done" }, "connect": { "asana": "asana" } }
```

## Use it

`examples/asana-create-task.json` is ejected as `workflows/v1/asana-create-task/asana-create-task.json`: `POST /asana/create-task` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.asana.com/reference/rest-api-reference) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
