# gitlab

Create GitLab issues and comments, start pipelines and check webhooks, on gitlab.com or your own GitLab.

| Node | What it does | Effects |
|---|---|---|
| `gitlab/create-issue@1` | Opens an issue in a project. `{project, title, description?, labels?, assigneeIds?, dueDate?, confidential?}` → `{status, iid?, url?}` | `gitlab.write` |
| `gitlab/add-comment@1` | Comments on an issue or a merge request. `{project, on?, iid, body}` → `{status, id?}` | `gitlab.write` |
| `gitlab/run-pipeline@1` | Starts a pipeline on a branch or tag, with variables. `{project, ref, variables?}` → `{status, id?, url?}` | `gitlab.pipeline` |
| `gitlab/verify-webhook@1` | Checks a GitLab webhook's X-Gitlab-Token against the connection's webhookSecret and answers the parsed event. `{token, body}` → `{kind, event}` | none |
| `gitlab/get-issue@1` | Reads an issue. `{project, iid}` → `{iid, title, description, state, labels, assignees, author, dueDate, url, createdAt, updatedAt}` | none |
| `gitlab/list-issues@1` | Lists a project's issues by state, label, assignee or words, the last changed first. `{project, state?, labels?, assignee?, search?, updatedAfter?, page?, limit?}` → `{issues, nextPage}` | none |
| `gitlab/update-issue@1` | Closes or opens an issue, or changes its text, labels, people or date. Only what is given changes. `{project, iid, state?, title?, description?, addLabels?, removeLabels?, assigneeIds?, dueDate?}` → `{iid, title, description, state, labels, assignees, author, dueDate, url, createdAt, updatedAt}` | `gitlab.write` |
| `gitlab/create-merge-request@1` | Opens a merge request. GitLab refuses a second open one between the same branches: conflict. `{project, title, sourceBranch, targetBranch, description?, labels?, assigneeIds?, reviewerIds?, removeSourceBranch?, squash?}` → `{iid, url}` | `gitlab.write` |
| `gitlab/list-merge-requests@1` | Lists a project's merge requests, the last changed first. `{project, state?, targetBranch?, author?, updatedAfter?, page?, limit?}` → `{mergeRequests, nextPage}` | none |
| `gitlab/get-file@1` | Reads a file of a repository, 5 MB at most. `{project, path, ref?}` → `{contentBase64, text, size, lastCommitId}` | none |
| `gitlab/commit-files@1` | Creates, changes, moves or deletes files in one commit. `{project, branch, message, files, newBranchFrom?}` → `{status, commitId?, url?}` | `gitlab.write` |
| `gitlab/create-release@1` | Makes a release, with its tag when there is none. One that exists is a conflict. `{project, tag, name?, description?, ref?}` → `{url}` | `gitlab.write` |
| `gitlab/ensure-webhook@1` | Leaves one webhook of a project at an address, however many times it runs. `{url, project, events, webhookId?}` → `{status, webhookId}` | `gitlab.webhook` |
| `gitlab/delete-webhook@1` | Deletes a webhook by its id, or every one at a url. `{webhookId?, url?, project}` → `{deleted}` | `gitlab.webhook` |

Errors are the catalog's common codes (STANDARD.md), the message in GitLab's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## The webhook registers itself

`ensure-webhook` leaves one webhook at the address, whether it runs once or a hundred times. The connection's webhookSecret signs what it sends, and goes with every update.

```json
{"name": "webhook", "node": "gitlab/ensure-webhook@1", "inputs": {"url": "${env.BLOK_PUBLIC_URL}/hooks/gitlab", "project": "acme/app", "events": ["issues"], "webhookId": "${kept.rows.0.webhook_id}"}, "connect": {"gitlab": "gitlab"}}
```

Keep the `webhookId` in a table, one row for each environment, and give the id back on the next run: a new domain then moves the same
webhook, and a preview makes one of its own instead of taking production's. Any other webhook at the same url is deleted: the address
is this step's alone. The recipe `service-webhooks` has the table, the hourly check and the run at publish.

## Connection

`gitlab`, provider `gitlab`:

- `token`: A personal, group or project access token with the api scope (secret).
- `webhookSecret`: The webhook's secret token, for verify-webhook (secret).
- `apiBase`: Optional. Default https://gitlab.com; the tests point it at the fake.

```bash
blokctl connection add gitlab --name gitlab --field token=<token>
```

## Writing twice

GitLab takes no idempotency key. So `create-issue`, `add-comment`, `run-pipeline` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "createIssue", "node": "gitlab/create-issue@1", "inputs": { "project": "acme/app", "title": "Broken login", "labels": [ "bug", "auth" ] }, "connect": { "gitlab": "gitlab" } }
```

```json
{ "name": "addComment", "node": "gitlab/add-comment@1", "inputs": { "project": "42", "iid": 14, "body": "Fixed" }, "connect": { "gitlab": "gitlab" } }
```

```json
{ "name": "runPipeline", "node": "gitlab/run-pipeline@1", "inputs": { "project": "42", "ref": "main", "variables": { "DEPLOY": true } }, "connect": { "gitlab": "gitlab" } }
```

```json
{ "name": "verifyWebhook", "node": "gitlab/verify-webhook@1", "inputs": { "token": "${request.headers.x-gitlab-token}", "body": "${request.rawBody}" }, "connect": { "gitlab": "gitlab" } }
```

## Use it

`examples/gitlab-create-issue.json` is ejected as `workflows/v1/gitlab-create-issue/gitlab-create-issue.json`: `POST /gitlab/create-issue` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.gitlab.com/api/rest/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## More steps

```json
{ "name": "getIssue", "node": "gitlab/get-issue@1", "inputs": { "project": "acme/app", "iid": 3 }, "connect": { "gitlab": "gitlab" } }
```

```json
{ "name": "listIssues", "node": "gitlab/list-issues@1", "inputs": { "project": "acme/app", "labels": [ "bug" ] }, "connect": { "gitlab": "gitlab" } }
```

```json
{ "name": "updateIssue", "node": "gitlab/update-issue@1", "inputs": { "project": "acme/app", "iid": 3, "state": "close", "addLabels": [ "done" ] }, "connect": { "gitlab": "gitlab" } }
```

```json
{ "name": "createMergeRequest", "node": "gitlab/create-merge-request@1", "inputs": { "project": "acme/app", "title": "Fix", "sourceBranch": "fix", "targetBranch": "main" }, "connect": { "gitlab": "gitlab" } }
```

```json
{ "name": "listMergeRequests", "node": "gitlab/list-merge-requests@1", "inputs": { "project": "acme/app" }, "connect": { "gitlab": "gitlab" } }
```

```json
{ "name": "getFile", "node": "gitlab/get-file@1", "inputs": { "project": "acme/app", "path": "docs/a.md" }, "connect": { "gitlab": "gitlab" } }
```

```json
{ "name": "commitFiles", "node": "gitlab/commit-files@1", "inputs": { "project": "acme/app", "branch": "main", "message": "docs", "files": [ { "action": "create", "path": "a.md", "text": "Hi" } ] }, "connect": { "gitlab": "gitlab" } }
```

```json
{ "name": "createRelease", "node": "gitlab/create-release@1", "inputs": { "project": "acme/app", "tag": "v1", "ref": "main" }, "connect": { "gitlab": "gitlab" } }
```

## Changelog

- 0.2.0: `gitlab/get-issue@1`, `gitlab/list-issues@1`, `gitlab/update-issue@1`, `gitlab/create-merge-request@1`, `gitlab/list-merge-requests@1`, `gitlab/get-file@1`, `gitlab/commit-files@1` and `gitlab/create-release@1`.
- 0.1.0: first release.
