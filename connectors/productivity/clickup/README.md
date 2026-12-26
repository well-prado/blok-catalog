# clickup

Create, update, list and comment on ClickUp tasks through the ClickUp API v2.

| Node | What it does | Effects |
|---|---|---|
| `clickup/create-task@1` | Creates a task in a list. `{listId, name, description?, markdown?, status?, priority?, assignees?, tags?, dueDate?, parent?, customFields?}` → `{status, id?, url?}` | `clickup.write` |
| `clickup/update-task@1` | Changes a task's name, description, status, priority or due date. Repeating it writes the same values again. `{taskId, name?, description?, status?, priority?, dueDate?}` → `{id, url, taskStatus}` | `clickup.write` |
| `clickup/list-tasks@1` | Lists a list's tasks, 100 a page. `{listId, page?, includeClosed?, updatedAfter?}` → `{tasks, lastPage}` | none |
| `clickup/add-comment@1` | Comments on a task. `{taskId, text, notifyAll?}` → `{status, id?}` | `clickup.write` |
| `clickup/get-task@1` | Reads a task, with its custom fields. `{taskId}` → `{id, name, description, taskStatus, priority, assignees, tags, dueDate, listId, parentId, url, updatedAt, customFields}` | none |
| `clickup/delete-task@1` | Sends a task to the trash. `{taskId}` → `{deleted}` | `clickup.delete` |
| `clickup/set-custom-field@1` | Sets a custom field of a task, or empties it. `{taskId, fieldId, value?}` → `{status}` | `clickup.write` |
| `clickup/tag-task@1` | Puts a tag of the space on a task, or takes it off. `{taskId, tag, remove?}` → `{status}` | `clickup.write` |
| `clickup/list-spaces@1` | Lists the workspaces the token reaches, with their spaces. `{}` → `{workspaces}` | none |
| `clickup/list-lists@1` | Lists a space's lists, the ones in folders too. `{spaceId}` → `{lists}` | none |
| `clickup/verify-webhook@1` | Checks the X-Signature of a webhook and answers its event, parsed. `{signature, body}` → `{type, taskId, event}` | none |
| `clickup/ensure-webhook@1` | Leaves one webhook of a Workspace, or one space, folder, list or task at an address, however many times it runs. `{url, teamId, events, spaceId?, folderId?, listId?, taskId?, webhookId?, aad?}` → `{status, webhookId, secretSealed}` | `clickup.webhook` |
| `clickup/delete-webhook@1` | Deletes a webhook by its id, or every one at a url. `{webhookId?, url?, teamId}` → `{deleted}` | `clickup.webhook` |

Errors are the catalog's common codes (STANDARD.md), the message in ClickUp's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## The webhook registers itself

`ensure-webhook` leaves one webhook at the address, whether it runs once or a hundred times. ClickUp makes the secret: it comes encrypted in secretSealed, on an update too.

```json
{"name": "webhook", "node": "clickup/ensure-webhook@1", "inputs": {"url": "${env.BLOK_PUBLIC_URL}/hooks/clickup", "teamId": "108", "events": ["taskCreated"], "webhookId": "${kept.rows.0.webhook_id}"}, "connect": {"clickup": "clickup", "key": "webhook-key"}}
```

Keep the `webhookId` and `secretSealed` in a table, one row for each environment, and give the id back on the next run: a new domain then moves the same
webhook, and a preview makes one of its own instead of taking production's. Any other webhook at the same url is deleted: the address
is this step's alone. The recipe `service-webhooks` has the table, the hourly check and the run at publish.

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

## More steps

Connection fields added in this version:

- `webhookSecret`: Optional. The webhook's secret, from ClickUp's answer when it was made (secret), for verify-webhook.

```json
{ "name": "getTask", "node": "clickup/get-task@1", "inputs": { "taskId": "8x" }, "connect": { "clickup": "clickup" } }
```

```json
{ "name": "deleteTask", "node": "clickup/delete-task@1", "inputs": { "taskId": "8x" }, "connect": { "clickup": "clickup" } }
```

```json
{ "name": "setCustomField", "node": "clickup/set-custom-field@1", "inputs": { "taskId": "8x", "fieldId": "f1", "value": 10 }, "connect": { "clickup": "clickup" } }
```

```json
{ "name": "tagTask", "node": "clickup/tag-task@1", "inputs": { "taskId": "8x", "tag": "web app" }, "connect": { "clickup": "clickup" } }
```

```json
{ "name": "listSpaces", "node": "clickup/list-spaces@1", "inputs": {}, "connect": { "clickup": "clickup" } }
```

```json
{ "name": "listLists", "node": "clickup/list-lists@1", "inputs": { "spaceId": "s1" }, "connect": { "clickup": "clickup" } }
```

```json
{ "name": "verifyWebhook", "node": "clickup/verify-webhook@1", "inputs": { "signature": "${request.headers.x-signature}", "body": "${request.rawBody}" }, "connect": { "clickup": "clickup" } }
```

## Changelog

- 0.2.0: `clickup/get-task@1`, `clickup/delete-task@1`, `clickup/set-custom-field@1`, `clickup/tag-task@1`, `clickup/list-spaces@1`, `clickup/list-lists@1` and `clickup/verify-webhook@1`.
- 0.1.0: first release.
