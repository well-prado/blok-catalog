# todoist

Create, complete and list Todoist tasks through the Todoist API v1.

| Node | What it does | Effects |
|---|---|---|
| `todoist/create-task@1` | Creates a task; dueString takes a date in words ("tomorrow at 12:00"). `{content, description?, projectId?, sectionId?, parentId?, labels?, priority?, dueString?, dueLang?, dueDate?}` → `{status, id?}` | `todoist.write` |
| `todoist/close-task@1` | Completes a task. `{taskId}` → `{id}` | `todoist.write` |
| `todoist/list-tasks@1` | Lists active tasks, a page at a time, of a project, a section or a label. `{projectId?, sectionId?, label?, limit?, cursor?}` → `{tasks, cursor}` | none |
| `todoist/get-task@1` | Reads a task. `{taskId}` → `{id, content, description, projectId, sectionId, labels, priority, dueDate, assigneeId, done, url}` | none |
| `todoist/update-task@1` | Changes a task. Only what is given changes. `{taskId, content?, description?, labels?, priority?, due?, assigneeId?}` → `{id, content, description, projectId, sectionId, labels, priority, dueDate, assigneeId, done, url}` | `todoist.write` |
| `todoist/move-task@1` | Moves a task to another project, section, or under another task. `{taskId, projectId?, sectionId?, parentId?}` → `{id, content, description, projectId, sectionId, labels, priority, dueDate, assigneeId, done, url}` | `todoist.write` |
| `todoist/reopen-task@1` | Marks a completed task as not done. `{taskId}` → `{status}` | `todoist.write` |
| `todoist/delete-task@1` | Deletes a task and the ones under it. `{taskId}` → `{deleted}` | `todoist.delete` |
| `todoist/add-comment@1` | Comments on a task or a project. `{taskId?, projectId?, text}` → `{status, commentId?}` | `todoist.write` |
| `todoist/list-projects@1` | Lists the projects. `{limit?, cursor?}` → `{projects, cursor}` | none |
| `todoist/verify-webhook@1` | Checks the X-Todoist-Hmac-SHA256 of a webhook and answers its event, parsed. `{signature, body}` → `{type, event}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Todoist's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`todoist`, provider `todoist`:

- `token`: A personal API token or an OAuth access token (secret).
- `apiBase`: Optional. Default https://api.todoist.com; the tests point it at the fake.

```bash
blokctl connection add todoist --name todoist --field token=<token>
```

## Writing twice

Todoist takes no idempotency key. So `create-task` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "createTask", "node": "todoist/create-task@1", "inputs": { "content": "Buy milk", "labels": [ "home" ], "dueString": "amanhã", "dueLang": "pt" }, "connect": { "todoist": "todoist" } }
```

```json
{ "name": "closeTask", "node": "todoist/close-task@1", "inputs": { "taskId": "6X" }, "connect": { "todoist": "todoist" } }
```

```json
{ "name": "listTasks", "node": "todoist/list-tasks@1", "inputs": { "projectId": "p1" }, "connect": { "todoist": "todoist" } }
```

## Use it

`examples/todoist-create-task.json` is ejected as `workflows/v1/todoist-create-task/todoist-create-task.json`: `POST /todoist/create-task` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.todoist.com/api/v1/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## More steps

Connection fields added in this version:

- `clientSecret`: Optional. The app's client secret (secret), for verify-webhook.

```json
{ "name": "getTask", "node": "todoist/get-task@1", "inputs": { "taskId": "6X" }, "connect": { "todoist": "todoist" } }
```

```json
{ "name": "updateTask", "node": "todoist/update-task@1", "inputs": { "taskId": "6X", "due": "tomorrow" }, "connect": { "todoist": "todoist" } }
```

```json
{ "name": "moveTask", "node": "todoist/move-task@1", "inputs": { "taskId": "6X", "projectId": "p1" }, "connect": { "todoist": "todoist" } }
```

```json
{ "name": "reopenTask", "node": "todoist/reopen-task@1", "inputs": { "taskId": "6X" }, "connect": { "todoist": "todoist" } }
```

```json
{ "name": "deleteTask", "node": "todoist/delete-task@1", "inputs": { "taskId": "6X" }, "connect": { "todoist": "todoist" } }
```

```json
{ "name": "addComment", "node": "todoist/add-comment@1", "inputs": { "taskId": "6X", "text": "Done" }, "connect": { "todoist": "todoist" } }
```

```json
{ "name": "listProjects", "node": "todoist/list-projects@1", "inputs": {}, "connect": { "todoist": "todoist" } }
```

```json
{ "name": "verifyWebhook", "node": "todoist/verify-webhook@1", "inputs": { "signature": "${request.headers.x-todoist-hmac-sha256}", "body": "${request.rawBody}" }, "connect": { "todoist": "todoist" } }
```

## Changelog

- 0.2.0: `todoist/get-task@1`, `todoist/update-task@1`, `todoist/move-task@1`, `todoist/reopen-task@1`, `todoist/delete-task@1`, `todoist/add-comment@1`, `todoist/list-projects@1` and `todoist/verify-webhook@1`.
- 0.1.0: first release.
