# gitea

Issues, pull requests, files, releases, workflows and webhooks of a Gitea or Forgejo server (Codeberg too).

| Node | What it does | Effects |
|---|---|---|
| `gitea/create-issue@1` | Opens an issue. `{repo, title, body?, labels?, assignees?, dueDate?}` → `{status, number?, url?}` | `gitea.write` |
| `gitea/get-issue@1` | Reads an issue, or a pull request's text and state. `{repo, number}` → `{number, title, body, state, labels, assignees, author, dueDate, url, createdAt, updatedAt}` | none |
| `gitea/list-issues@1` | Lists a repository's issues, the newest first. `{repo, state?, labels?, query?, updatedAfter?, page?, limit?}` → `{issues, total}` | none |
| `gitea/update-issue@1` | Changes an issue: its text, state, people or labels. `{repo, number, title?, body?, state?, assignees?, labels?}` → `{number, title, body, state, labels, assignees, author, dueDate, url, createdAt, updatedAt}` | `gitea.write` |
| `gitea/add-comment@1` | Comments on an issue or a pull request. `{repo, number, body}` → `{status, id?, url?}` | `gitea.write` |
| `gitea/create-pull-request@1` | Opens a pull request; one that is open for the same branches is conflict. `{repo, title, sourceBranch, targetBranch, body?, labels?, assignees?, reviewers?}` → `{number, url}` | `gitea.write` |
| `gitea/list-pull-requests@1` | Lists a repository's pull requests. `{repo, state?, sort?, page?, limit?}` → `{pullRequests, total}` | none |
| `gitea/get-file@1` | Reads a file of a repository. `{repo, path, ref?}` → `{contentBase64, text, size, sha}` | none |
| `gitea/commit-files@1` | Writes and deletes files in one commit. `{repo, message, files, branch?, newBranch?}` → `{status, commit?, url?}` | `gitea.write` |
| `gitea/create-release@1` | Publishes a release, and its tag when it does not exist; a tag that has one is conflict. `{repo, tag, name?, body?, ref?, draft?, prerelease?}` → `{id, url}` | `gitea.write` |
| `gitea/run-workflow@1` | Starts a Gitea Actions workflow that has the workflow_dispatch trigger. `{repo, workflow, ref, inputs?}` → `{status}` | `gitea.write` |
| `gitea/verify-webhook@1` | Checks a Gitea or Forgejo webhook's signature and answers its event. `{signature, event, body}` → `{event, action, repo, number, sender, ref, data}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Gitea's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`gitea`, provider `gitea`:

- `url`: The server's address, e.g. https://git.example.com or https://codeberg.org.
- `token`: An access token (secret): Settings, Applications.
- `webhookSecret`: The webhook's secret, for verify-webhook.

```bash
blokctl connection add gitea --name gitea --field url=<url> --field token=<token>
```

Gitea lists a pull request among the issues only when asked, and gives both the same numbers.

## Writing twice

Gitea takes no idempotency key. So `create-issue`, `add-comment`, `commit-files`, `run-workflow` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` or `{"status": "maybe_committed"}` or `{"status": "maybe_started"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createIssue", "node": "gitea/create-issue@1", "inputs": { "repo": "live/loja", "title": "Bug", "labels": [ "bug" ], "dueDate": "2026-02-01" }, "connect": { "gitea": "gitea" } }
```

```json
{ "name": "getIssue", "node": "gitea/get-issue@1", "inputs": { "repo": "live/loja", "number": 1 }, "connect": { "gitea": "gitea" } }
```

```json
{ "name": "listIssues", "node": "gitea/list-issues@1", "inputs": { "repo": "live/loja", "state": "all", "labels": [ "bug", "pix" ], "limit": 1 }, "connect": { "gitea": "gitea" } }
```

```json
{ "name": "updateIssue", "node": "gitea/update-issue@1", "inputs": { "repo": "live/loja", "number": 1, "state": "closed", "labels": [ "bug" ] }, "connect": { "gitea": "gitea" } }
```

```json
{ "name": "addComment", "node": "gitea/add-comment@1", "inputs": { "repo": "live/loja", "number": 1, "body": "Feito" }, "connect": { "gitea": "gitea" } }
```

```json
{ "name": "createPullRequest", "node": "gitea/create-pull-request@1", "inputs": { "repo": "live/loja", "title": "Pix", "sourceBranch": "pix", "targetBranch": "main" }, "connect": { "gitea": "gitea" } }
```

```json
{ "name": "listPullRequests", "node": "gitea/list-pull-requests@1", "inputs": { "repo": "live/loja", "state": "all" }, "connect": { "gitea": "gitea" } }
```

```json
{ "name": "getFile", "node": "gitea/get-file@1", "inputs": { "repo": "live/loja", "path": "docs/a b.md", "ref": "main" }, "connect": { "gitea": "gitea" } }
```

```json
{ "name": "commitFiles", "node": "gitea/commit-files@1", "inputs": { "repo": "live/loja", "message": "Docs", "files": [ { "path": "docs/a b.md", "text": "Olá" } ], "branch": "main" }, "connect": { "gitea": "gitea" } }
```

```json
{ "name": "createRelease", "node": "gitea/create-release@1", "inputs": { "repo": "live/loja", "tag": "v1" }, "connect": { "gitea": "gitea" } }
```

```json
{ "name": "runWorkflow", "node": "gitea/run-workflow@1", "inputs": { "repo": "live/loja", "workflow": "deploy.yml", "ref": "main", "inputs": { "env": "prod" } }, "connect": { "gitea": "gitea" } }
```

```json
{ "name": "verifyWebhook", "node": "gitea/verify-webhook@1", "inputs": { "signature": "${request.headers.x-gitea-signature}", "event": "${request.headers.x-gitea-event}", "body": "${request.rawBody}" }, "connect": { "gitea": "gitea" } }
```

## Use it

`examples/gitea-create-issue.json` is ejected as `workflows/v1/gitea-create-issue/gitea-create-issue.json`: `POST /gitea/create-issue` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.gitea.com/development/api-usage) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
