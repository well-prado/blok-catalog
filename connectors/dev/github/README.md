# github

Opens issues, comments, starts GitHub Actions workflows and verifies webhook signatures through the GitHub REST API
(`X-GitHub-Api-Version: 2022-11-28`).

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `github/create-issue@1` | `POST /repos/{owner}/{repo}/issues`: `{owner, repo, title, body?, labels?, assignees?}` → `{status: "created", number, id, url}` | the API five below | `github.write` |
| `github/add-comment@1` | `POST /repos/{owner}/{repo}/issues/{number}/comments`: `{owner, repo, number, body}` → `{status: "created", commentId, url}` | the API five below | `github.write` |
| `github/dispatch-workflow@1` | `POST .../actions/workflows/{workflow}/dispatches` (204): `{owner, repo, workflow, ref, inputs?}` → `{status: "dispatched", workflow, ref}` | the API five below | `github.dispatch` |
| `github/verify-webhook@1` | checks `X-Hub-Signature-256` (`sha256=` + HMAC-SHA256 hex of the raw body under `webhookSecret`, constant-time compare): `{payload, signature}` → `{verified: true}` | `invalid_signature` | none |

The API nodes' errors are the catalog's common codes (STANDARD.md), the message in GitHub's words: `invalid_input`
(400, 422 `Validation Failed`: an unknown ref, an undeclared input, no `workflow_dispatch` trigger), `unauthorized`
(401 `Bad credentials`), `forbidden` (a 403 that is not a rate limit), `not_found` (404: an unknown repository, issue or
workflow, or one the token cannot see), `conflict` (409), `provider_rejected` (410: issues turned off; any other 4xx),
`rate_limited` (429, or a 403 with `retry-after` or `x-ratelimit-remaining: 0`; the message gives the wait),
`upstream_unavailable` (no answer, a dropped connection, a 5xx).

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

## Changelog

- 0.2.0: catalog standard v1. Common error codes: `github_refused` is now `invalid_input`, `forbidden`, `conflict`
  or `provider_rejected` by HTTP status; `github_unauthorized`, `github_not_found`, `github_rate_limited` and
  `github_unreachable` are `unauthorized`, `not_found`, `rate_limited` and `upstream_unavailable`;
  `github_bad_signature` is `invalid_signature`. A `<node>.test.json` beside each contract (verify-webhook's with a
  signature computed under a test secret).
- 0.1.0: first release.
