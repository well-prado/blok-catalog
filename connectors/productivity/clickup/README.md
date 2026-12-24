# clickup

Create, update, list and comment on ClickUp tasks through the ClickUp API v2.

| Node | What it does | Effects |
|---|---|---|
| `clickup/create-task@1` | Creates a task in a list. `{listId, name, description?, markdown?, status?, priority?, assignees?, tags?, dueDate?, parent?, customFields?}` → `{status, id?, url?}` | `clickup.write` |
| `clickup/update-task@1` | Changes a task's name, description, status, priority or due date. Repeating it writes the same values again. `{taskId, name?, description?, status?, priority?, dueDate?}` → `{id, url, taskStatus}` | `clickup.write` |
| `clickup/list-tasks@1` | Lists a list's tasks, 100 a page. `{listId, page?, includeClosed?, updatedAfter?}` → `{tasks, lastPage}` | none |
| `clickup/add-comment@1` | Comments on a task. `{taskId, text, notifyAll?}` → `{status, id?}` | `clickup.write` |

Errors are the catalog's common codes (STANDARD.md), the message in ClickUp's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`clickup`, provider `clickup`:

- `token`: A personal API token (pk_...) or an OAuth access token (secret), sent as the Authorization header.
- `apiBase`: Optional. Default https://api.clickup.com/api/v2; the tests point it at the fake.

```bash
blokctl connection add clickup --name clickup --field token=<token>
```

## Writing twice

ClickUp takes no idempotency key. So `create-task`, `add-comment` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "createTask", "node": "clickup/create-task@1", "inputs": { "listId": "901", "name": "Call Ada", "priority": 2, "dueDate": 1767225600000 }, "connect": { "clickup": "clickup" } }
```

```json
{ "name": "updateTask", "node": "clickup/update-task@1", "inputs": { "taskId": "86abc", "status": "to do" }, "connect": { "clickup": "clickup" } }
```

```json
{ "name": "listTasks", "node": "clickup/list-tasks@1", "inputs": { "listId": "901", "includeClosed": true }, "connect": { "clickup": "clickup" } }
```

```json
{ "name": "addComment", "node": "clickup/add-comment@1", "inputs": { "taskId": "86abc", "text": "Done" }, "connect": { "clickup": "clickup" } }
```

## Use it

`examples/clickup-create-task.json` is ejected as `workflows/v1/clickup-create-task/clickup-create-task.json`: `POST /clickup/create-task` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.clickup.com/reference) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
