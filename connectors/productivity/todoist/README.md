# todoist

Create, complete and list Todoist tasks through the Todoist API v1.

| Node | What it does | Effects |
|---|---|---|
| `todoist/create-task@1` | Creates a task; dueString takes a date in words ("tomorrow at 12:00"). `{content, description?, projectId?, sectionId?, parentId?, labels?, priority?, dueString?, dueLang?, dueDate?}` → `{status, id?}` | `todoist.write` |
| `todoist/close-task@1` | Completes a task. `{taskId}` → `{id}` | `todoist.write` |
| `todoist/list-tasks@1` | Lists active tasks, a page at a time, of a project, a section or a label. `{projectId?, sectionId?, label?, limit?, cursor?}` → `{tasks, cursor}` | none |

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

## Changelog

- 0.1.0: first release.
