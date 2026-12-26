# google-tasks

Create, complete and list Google Tasks through the Tasks API v1.

| Node | What it does | Effects |
|---|---|---|
| `google-tasks/create-task@1` | Creates a task in a list. `{title, listId?, notes?, dueOn?}` → `{status, id?}` | `google-tasks.write` |
| `google-tasks/complete-task@1` | Marks a task as done. `{taskId, listId?}` → `{id}` | `google-tasks.write` |
| `google-tasks/list-tasks@1` | Lists a list's tasks, a page at a time. `{listId?, includeDone?, limit?, cursor?}` → `{tasks, cursor}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in the Google Tasks API's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. A 403 whose reason is a rate limit is `rate_limited`, a spent daily quota `quota_exceeded`.

## Connection

`google`, provider `google`:

- `accessToken`: A Google OAuth 2.0 access token with the tasks scope (secret). BLOK renews it for a connected account.
- `apiBase`: Optional. Default https://tasks.googleapis.com; the tests point it at the fake.

```bash
blokctl connection add google --name google --field accessToken=<accessToken>
```

## Writing twice

the Google Tasks API takes no idempotency key. So `create-task` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "createTask", "node": "google-tasks/create-task@1", "inputs": { "title": "Buy milk", "listId": "l1", "dueOn": "2027-01-10" }, "connect": { "google": "google" } }
```

```json
{ "name": "completeTask", "node": "google-tasks/complete-task@1", "inputs": { "taskId": "t1", "listId": "l1" }, "connect": { "google": "google" } }
```

```json
{ "name": "listTasks", "node": "google-tasks/list-tasks@1", "inputs": { "listId": "l1" }, "connect": { "google": "google" } }
```

## Use it

`examples/google-tasks-create-task.json` is ejected as `workflows/v1/google-tasks-create-task/google-tasks-create-task.json`: `POST /google-tasks/create-task` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.google.com/workspace/tasks/reference/rest) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add google --name google-app --field clientId=... --field clientSecret=...
blokctl connection connect google --connector google-tasks
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Turn on this API in the Google Cloud project of the client. While the project's consent
screen is in Testing, Google ends the sign-in after seven days: publish it, or keep it Internal to your Workspace.

## Changelog

- 0.1.4: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.1.0: first release.
