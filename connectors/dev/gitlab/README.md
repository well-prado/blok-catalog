# gitlab

Create GitLab issues and comments, start pipelines and check webhooks, on gitlab.com or your own GitLab.

| Node | What it does | Effects |
|---|---|---|
| `gitlab/create-issue@1` | Opens an issue in a project. `{project, title, description?, labels?, assigneeIds?, dueDate?, confidential?}` → `{status, iid?, url?}` | `gitlab.write` |
| `gitlab/add-comment@1` | Comments on an issue or a merge request. `{project, on?, iid, body}` → `{status, id?}` | `gitlab.write` |
| `gitlab/run-pipeline@1` | Starts a pipeline on a branch or tag, with variables. `{project, ref, variables?}` → `{status, id?, url?}` | `gitlab.pipeline` |
| `gitlab/verify-webhook@1` | Checks a GitLab webhook's X-Gitlab-Token against the connection's webhookSecret and answers the parsed event. `{token, body}` → `{kind, event}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in GitLab's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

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

## Changelog

- 0.1.0: first release.
