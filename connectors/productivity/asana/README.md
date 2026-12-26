# asana

Create, update, list and comment on Asana tasks through the Asana REST API.

| Node | What it does | Effects |
|---|---|---|
| `asana/create-task@1` | Creates a task in a project, or in a workspace. `{name, projectId?, workspaceId?, notes?, assignee?, dueOn?, customFields?}` → `{status, id?, url?}` | `asana.write` |
| `asana/update-task@1` | Changes a task, or completes it. Repeating it writes the same values again. `{taskId, name?, notes?, assignee?, dueOn?, completed?, customFields?}` → `{id, completed}` | `asana.write` |
| `asana/list-tasks@1` | Lists a project's tasks, a page at a time. `{projectId, onlyOpen?, limit?, offset?}` → `{tasks, offset}` | none |
| `asana/add-comment@1` | Comments on a task. `{taskId, text}` → `{status, id?}` | `asana.write` |
| `asana/get-task@1` | Reads a task, with its custom fields. `{taskId}` → `{id, name, notes, completed, completedAt, dueOn, assignee, projects, parentId, url, modifiedAt, customFields}` | none |
| `asana/create-subtask@1` | Adds a task under another. `{parentId, name, notes?, assignee?, dueOn?}` → `{status, id?, url?}` | `asana.write` |
| `asana/delete-task@1` | Sends a task to the trash. `{taskId}` → `{deleted}` | `asana.delete` |
| `asana/search-tasks@1` | Finds a workspace's tasks by words, project, person or state, the last changed first. Asana answers 100 at most. `{workspaceId, text?, projectId?, assignee?, completed?, dueBefore?, modifiedAfter?, limit?}` → `{tasks}` | none |
| `asana/move-to-section@1` | Puts a task in a section: a column of the board. `{taskId, sectionId}` → `{status}` | `asana.write` |
| `asana/list-projects@1` | Lists a workspace's projects that are not archived. `{workspaceId, limit?, offset?}` → `{projects, offset}` | none |
| `asana/list-sections@1` | Lists a project's sections, in order. `{projectId}` → `{sections}` | none |
| `asana/verify-webhook@1` | Checks the X-Hook-Signature of a webhook and answers its events, parsed. `{signature, body}` → `{events}` | none |
| `asana/ensure-webhook@1` | Leaves one webhook of a project, task or other resource at an address, however many times it runs. `{url, workspace, resource, filters?, renew?, webhookId?, aad?}` → `{status, webhookId, secretSealed}` | `asana.webhook` |
| `asana/delete-webhook@1` | Deletes a webhook by its id, or every one at a url. `{webhookId?, url?, workspace, resource}` → `{deleted}` | `asana.webhook` |

Errors are the catalog's common codes (STANDARD.md), the message in Asana's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. `provider_rejected` also covers Asana's 402 (the feature is not in the workspace's plan).

## The webhook registers itself

`ensure-webhook` leaves one webhook at the address, whether it runs once or a hundred times. Asana gives its secret once, when the webhook is made: it comes encrypted in secretSealed. The route must be up and answer Asana's first request (see the README).

```json
{"name": "webhook", "node": "asana/ensure-webhook@1", "inputs": {"url": "${env.BLOK_PUBLIC_URL}/hooks/asana", "workspace": "w1", "resource": "p1", "webhookId": "${kept.rows.0.webhook_id}"}, "connect": {"asana": "asana", "key": "webhook-key"}}
```

Keep the `webhookId` and `secretSealed` in a table, one row for each environment, and give the id back on the next run: a new domain then moves the same
webhook, and a preview makes one of its own instead of taking production's. Any other webhook at the same url is deleted: the address
is this step's alone. The recipe `service-webhooks` has the table, the hourly check and the run at publish.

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

## More steps

Asana starts a webhook with a request whose `X-Hook-Secret` header the route must send back, before it answers the call that makes
the webhook. So the route has `"response": { "headers": { "x-hook-secret": "${request.headers.x-hook-secret}" } }`, and its steps run
only for a signed notice, `"if": "${request.headers.x-hook-signature} != null"`. `ensure-webhook` answers that secret encrypted;
made by hand, it is the connection's `webhookSecret`. `search-tasks` needs a paid Asana plan.

Connection fields added in this version:

- `webhookSecret`: Optional. The X-Hook-Secret Asana gave when the webhook was made (secret), for verify-webhook.

```json
{ "name": "getTask", "node": "asana/get-task@1", "inputs": { "taskId": "1" }, "connect": { "asana": "asana" } }
```

```json
{ "name": "createSubtask", "node": "asana/create-subtask@1", "inputs": { "parentId": "1", "name": "Test" }, "connect": { "asana": "asana" } }
```

```json
{ "name": "deleteTask", "node": "asana/delete-task@1", "inputs": { "taskId": "1" }, "connect": { "asana": "asana" } }
```

```json
{ "name": "searchTasks", "node": "asana/search-tasks@1", "inputs": { "workspaceId": "w1", "completed": false }, "connect": { "asana": "asana" } }
```

```json
{ "name": "moveToSection", "node": "asana/move-to-section@1", "inputs": { "taskId": "1", "sectionId": "s1" }, "connect": { "asana": "asana" } }
```

```json
{ "name": "listProjects", "node": "asana/list-projects@1", "inputs": { "workspaceId": "w1" }, "connect": { "asana": "asana" } }
```

```json
{ "name": "listSections", "node": "asana/list-sections@1", "inputs": { "projectId": "p1" }, "connect": { "asana": "asana" } }
```

```json
{ "name": "verifyWebhook", "node": "asana/verify-webhook@1", "inputs": { "signature": "${request.headers.x-hook-signature}", "body": "${request.rawBody}" }, "connect": { "asana": "asana" } }
```

## Changelog

- 0.2.0: `asana/get-task@1`, `asana/create-subtask@1`, `asana/delete-task@1`, `asana/search-tasks@1`, `asana/move-to-section@1`, `asana/list-projects@1`, `asana/list-sections@1` and `asana/verify-webhook@1`.
- 0.1.0: first release.
