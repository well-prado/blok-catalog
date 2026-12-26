# github

Reads, opens and changes issues, files, pull requests and releases, comments, starts GitHub Actions workflows and
verifies webhook signatures through the GitHub REST API
(`X-GitHub-Api-Version: 2022-11-28`).

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `github/create-issue@1` | `POST /repos/{owner}/{repo}/issues`: `{owner, repo, title, body?, labels?, assignees?}` → `{status: "created", number, id, url}` | the API five below | `github.write` |
| `github/add-comment@1` | `POST /repos/{owner}/{repo}/issues/{number}/comments`: `{owner, repo, number, body}` → `{status: "created", commentId, url}` | the API five below | `github.write` |
| `github/dispatch-workflow@1` | `POST .../actions/workflows/{workflow}/dispatches` (204): `{owner, repo, workflow, ref, inputs?}` → `{status: "dispatched", workflow, ref}` | the API five below | `github.dispatch` |
| `github/verify-webhook@1` | checks `X-Hub-Signature-256` (`sha256=` + HMAC-SHA256 hex of the raw body under `webhookSecret`, constant-time compare): `{payload, signature}` → `{verified: true}` | `invalid_signature` | none |
| `github/get-issue@1` | Reads an issue or pull request by number. `{owner, repo, number}` → `{issue}` | the common codes | none |
| `github/list-issues@1` | Lists a repository's issues, newest first; pull requests are left out unless asked for. `{owner, repo, state?, labels?, assignee?, since?, includePullRequests?, perPage?, page?}` → `{issues, hasMore}` | the common codes | none |
| `github/update-issue@1` | Changes an issue's title, text, state, labels or people. Only what is given changes; labels and assignees replace the old ones. `{owner, repo, number, title?, body?, state?, stateReason?, labels?, assignees?}` → `{issue}` | the common codes | `github.write` |
| `github/search-issues@1` | Finds issues and pull requests with GitHub's search, for example repo:ada/shop is:open label:bug. `{query, sort?, order?, perPage?, page?}` → `{total, issues}` | the common codes | none |
| `github/get-file@1` | Reads a file of a repository, 1 MB at most, as text or base64. `{owner, repo, path, ref?}` → `{path, sha, size, encoding, content, url}` | the common codes | none |
| `github/put-file@1` | Creates or replaces a file with one commit. The same content again makes no commit. `{owner, repo, path, content, encoding?, message, branch?, sha?}` → `{changed, sha, commit}` | the common codes | `github.write` |
| `github/delete-file@1` | Deletes a file with one commit. `{owner, repo, path, message, branch?, sha?}` → `{deleted, commit}` | the common codes | `github.write` |
| `github/list-pull-requests@1` | Lists a repository's pull requests, newest first. `{owner, repo, state?, base?, head?, perPage?, page?}` → `{pullRequests, hasMore}` | the common codes | none |
| `github/create-pull-request@1` | Opens a pull request. One already open for the same branches is conflict. `{owner, repo, title, head, base, body?, draft?}` → `{status, number?, url?}` | the common codes | `github.write` |
| `github/list-commits@1` | Lists a branch's commits, newest first. `{owner, repo, ref?, path?, since?, until?, perPage?, page?}` → `{commits, hasMore}` | the common codes | none |
| `github/list-releases@1` | Lists a repository's releases, newest first. `{owner, repo, perPage?, page?}` → `{releases, hasMore}` | the common codes | none |
| `github/create-release@1` | Publishes a release, making its tag when it does not exist. A tag that already has one is conflict. `{owner, repo, tag, target?, name?, body?, generateNotes?, draft?, prerelease?}` → `{status, releaseId?, url?}` | the common codes | `github.write` |
| `github/get-repo@1` | Reads a repository: its main branch, stars, open issues and visibility. `{owner, repo}` → `{fullName, description, private, archived, defaultBranch, language, topics, stars, forks, openIssues, url, pushedAt}` | the common codes | none |
| `github/ensure-webhook@1` | Leaves one webhook of a repository at an address, however many times it runs. `{url, owner, repo, events, webhookId?}` → `{status, webhookId}` | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `provider_rejected`, `rate_limited`, `upstream_unavailable` | `github.webhook` |
| `github/delete-webhook@1` | Deletes a webhook by its id, or every one at a url. `{webhookId?, url?, owner, repo}` → `{deleted}` | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `provider_rejected`, `rate_limited`, `upstream_unavailable` | `github.webhook` |

The API nodes' errors are the catalog's common codes (STANDARD.md), the message in GitHub's words: `invalid_input`
(400, 422 `Validation Failed`: an unknown ref, an undeclared input, no `workflow_dispatch` trigger), `unauthorized`
(401 `Bad credentials`), `forbidden` (a 403 that is not a rate limit), `not_found` (404: an unknown repository, issue or
workflow, or one the token cannot see), `conflict` (409), `provider_rejected` (410: issues turned off; any other 4xx),
`rate_limited` (429, or a 403 with `retry-after` or `x-ratelimit-remaining: 0`; the message gives the wait),
`upstream_unavailable` (no answer, a dropped connection, a 5xx).

## The webhook registers itself

`ensure-webhook` leaves one webhook at the address, whether it runs once or a hundred times. The connection's webhookSecret signs what it sends, and goes with every update.

```json
{"name": "webhook", "node": "github/ensure-webhook@1", "inputs": {"url": "${env.BLOK_PUBLIC_URL}/hooks/github", "owner": "acme", "repo": "app", "events": ["issues"], "webhookId": "${kept.rows.0.webhook_id}"}, "connect": {"github": "github"}}
```

Keep the `webhookId` in a table, one row for each environment, and give the id back on the next run: a new domain then moves the same
webhook, and a preview makes one of its own instead of taking production's. Any other webhook at the same url is deleted: the address
is this step's alone. The recipe `service-webhooks` has the table, the hourly check and the run at publish.

## Connection

`github`, provider `github`:

- `token`: a fine-grained personal access token or a GitHub App installation token (Issues write; Actions write for
  `dispatch-workflow`). It travels only in the `Authorization` header and never appears in an error.
- `webhookSecret`: the webhook's secret, used only by `verify-webhook`.
- `apiBase` (optional): default `https://api.github.com`; GitHub Enterprise Server is `https://<host>/api/v3`.

```bash
blokctl connection add github --name github --field token=<token> --field webhookSecret=<webhook secret>
```

## Writing twice

GitHub takes no idempotency key on issues, comments or dispatches. So each acts only when `ctx.stepStarts` is 1; a
step that has started before (a crash or timeout after it began) does nothing and answers `maybe_created` (or
`maybe_dispatched`), and `upstream_unavailable` says it may have acted. Search the issues or the workflow's runs to see.

## Verifying webhooks

`verify-webhook` needs the body exactly as GitHub sent it. An `http` trigger's workflow sees the parsed body, so on a
webhook route use the trigger's own check (`"signature": {"scheme": "github", ...}`) instead; this node is for a raw body
that reaches a workflow another way (a queue job, a relay).

## Steps

```json
{ "name": "issue", "node": "github/create-issue@1", "inputs": { "owner": "acme", "repo": "app", "title": "${request.body.title}", "body": "${request.body.text}", "labels": ["feedback"] }, "connect": { "github": "github" } }
```

```json
{ "name": "reply", "node": "github/add-comment@1", "inputs": { "owner": "acme", "repo": "app", "number": "${issue.number}", "body": "Thanks, we are on it." }, "connect": { "github": "github" } }
```

```json
{ "name": "deploy", "node": "github/dispatch-workflow@1", "inputs": { "owner": "acme", "repo": "app", "workflow": "deploy.yml", "ref": "main", "inputs": { "env": "prod" } }, "connect": { "github": "github" } }
```

```json
{ "name": "verify", "node": "github/verify-webhook@1", "inputs": { "payload": "${request.body.raw}", "signature": "${request.body.signature}" }, "connect": { "github": "github" } }
```

## Use it

`examples/github-feedback.json` is ejected as `workflows/v1/github-feedback/github-feedback.json`: `POST /feedback`
opens an issue labelled `feedback` for a signed-in caller. Set `owner` and `repo` to yours. It passes `blokctl check`.

## Fake and tests

`fake/server.ts` is one repository (`acme/app`, branch `main`, workflows `deploy.yml` with input `environment` and
`ci.yml` without `workflow_dispatch`) on `kit/fake-http.ts`: a wrong token answers 401, an unknown repository, issue or
workflow 404, a missing title or body, an unknown ref or an undeclared input 422; `fake.limit(headers)` answers the next
request 403 with the rate-limit headers given; a test scripts 410, 429, 5xx or a dropped connection. The webhook tests
use GitHub's documented example vector, a signature computed in the test, and a tampered body that must fail.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and token
```

## More steps

The token needs Contents (read, or write for `put-file`, `delete-file` and `create-release`), Issues and Pull requests.
`put-file` and `delete-file` look up the file's `sha` themselves when it is not given; pass the one `get-file` answered to
be refused with `conflict` when somebody changed the file since. The same content again makes no commit.

```json
{ "name": "getIssue", "node": "github/get-issue@1", "inputs": { "owner": "ada", "repo": "shop", "number": 7 }, "connect": { "github": "github" } }
```

```json
{ "name": "listIssues", "node": "github/list-issues@1", "inputs": { "owner": "ada", "repo": "shop", "labels": [ "bug", "p1" ], "perPage": 50 }, "connect": { "github": "github" } }
```

```json
{ "name": "updateIssue", "node": "github/update-issue@1", "inputs": { "owner": "ada", "repo": "shop", "number": 7, "state": "closed", "stateReason": "completed" }, "connect": { "github": "github" } }
```

```json
{ "name": "searchIssues", "node": "github/search-issues@1", "inputs": { "query": "repo:ada/shop is:open crash", "sort": "updated" }, "connect": { "github": "github" } }
```

```json
{ "name": "getFile", "node": "github/get-file@1", "inputs": { "owner": "ada", "repo": "shop", "path": "docs/a b.md", "ref": "dev" }, "connect": { "github": "github" } }
```

```json
{ "name": "putFile", "node": "github/put-file@1", "inputs": { "owner": "ada", "repo": "shop", "path": "a.txt", "content": "hi", "message": "Say hi" }, "connect": { "github": "github" } }
```

```json
{ "name": "deleteFile", "node": "github/delete-file@1", "inputs": { "owner": "ada", "repo": "shop", "path": "b.txt", "message": "Drop it" }, "connect": { "github": "github" } }
```

```json
{ "name": "listPullRequests", "node": "github/list-pull-requests@1", "inputs": { "owner": "ada", "repo": "shop", "base": "main" }, "connect": { "github": "github" } }
```

```json
{ "name": "createPullRequest", "node": "github/create-pull-request@1", "inputs": { "owner": "ada", "repo": "shop", "title": "Fix it", "head": "fix", "base": "main", "body": "Why" }, "connect": { "github": "github" } }
```

```json
{ "name": "listCommits", "node": "github/list-commits@1", "inputs": { "owner": "ada", "repo": "shop", "ref": "dev" }, "connect": { "github": "github" } }
```

```json
{ "name": "listReleases", "node": "github/list-releases@1", "inputs": { "owner": "ada", "repo": "shop", "perPage": 1 }, "connect": { "github": "github" } }
```

```json
{ "name": "createRelease", "node": "github/create-release@1", "inputs": { "owner": "ada", "repo": "shop", "tag": "v1", "generateNotes": true }, "connect": { "github": "github" } }
```

```json
{ "name": "getRepo", "node": "github/get-repo@1", "inputs": { "owner": "ada", "repo": "shop" }, "connect": { "github": "github" } }
```

## Changelog

- 0.3.0: `github/get-issue@1`, `github/list-issues@1`, `github/update-issue@1`, `github/search-issues@1`, `github/get-file@1`, `github/put-file@1`, `github/delete-file@1`, `github/list-pull-requests@1`, `github/create-pull-request@1`, `github/list-commits@1`, `github/list-releases@1`, `github/create-release@1`, `github/get-repo@1`.
- 0.2.0: catalog standard v1. Common error codes: `github_refused` is now `invalid_input`, `forbidden`, `conflict`
  or `provider_rejected` by HTTP status; `github_unauthorized`, `github_not_found`, `github_rate_limited` and
  `github_unreachable` are `unauthorized`, `not_found`, `rate_limited` and `upstream_unavailable`;
  `github_bad_signature` is `invalid_signature`. A `<node>.test.json` beside each contract (verify-webhook's with a
  signature computed under a test secret).
- 0.1.0: first release.
