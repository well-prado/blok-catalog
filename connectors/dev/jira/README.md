# jira

Creates, finds, reads, changes, moves and comments on Jira Cloud issues through the REST API v3, and checks the webhooks
Jira sends.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `jira/create-issue@1` | `POST /rest/api/3/issue`: `{projectKey, summary, issueType? (Task), description?, labels?, priority?, assigneeAccountId?, parentKey?}` → `{status: "created", id, key, url}` or `{status: "maybe_created"}` | `invalid_input` (a bad key, empty summary, a 400 with Jira's field errors), `unauthorized` (401), `forbidden` (403), `not_found` (404), `rate_limited` (429, with Retry-After), `upstream_unavailable` (5xx, no answer, a dropped connection), `timeout` | `jira.write` |
| `jira/search-issues@1` | Finds issues with JQL, one page at a time. `{jql, fields?, limit?, pageToken?}` → `{issues, nextPageToken}` | the common codes | none |
| `jira/get-issue@1` | Reads an issue. `{issueKey, fields?}` → `{issue}` | the common codes | none |
| `jira/update-issue@1` | Changes an issue's fields. Only what is given changes; the status moves with transition-issue. `{issueKey, summary?, description?, priority?, labels?, assigneeAccountId?, dueDate?, fields?}` → `{updated}` | the common codes | `jira.write` |
| `jira/transition-issue@1` | Moves an issue to another status, by the status's or the transition's name. An issue already there stays, with no error. `{issueKey, to}` → `{moved, status}` | the common codes | `jira.write` |
| `jira/add-comment@1` | Comments on an issue, in plain text. `{issueKey, body}` → `{status, commentId?}` | the common codes | `jira.write` |
| `jira/add-attachment@1` | Attaches a file, 10 MB at most, to an issue. `{issueKey, filename, contentBase64}` → `{status, attachmentId?}` | the common codes | `jira.write` |
| `jira/find-users@1` | Finds people by name or email, for their accountId. `{query, limit?}` → `{users}` | the common codes | none |
| `jira/verify-webhook@1` | Checks the X-Hub-Signature of a webhook Jira sends (HMAC-SHA256 of the raw body under the webhook's secret) and answers the event, parsed. `{signature, body}` → `{type, issueKey, event}` | the common codes | none |

`description` is plain text; the node sends it as Atlassian Document Format (API v3 takes nothing else): a paragraph
per block separated by a blank line, a hard break per line inside a block.

## Connection

`jira`, provider `jira`:

- `site`: `acme` for `https://acme.atlassian.net`.
- `email` and `apiToken`: the account's email and an API token (id.atlassian.com > Security > API tokens), sent as
  Basic `email:apiToken`. Never in an error message.
- `webhookSecret` (optional): the secret of a Jira webhook. Needed by `verify-webhook`.
- `apiBase` (optional): the fake in tests. Default `https://{site}.atlassian.net`.

```bash
blokctl connection add jira --name jira --field site=acme --field email=dev@acme.com --field apiToken=<token>
```

## Sending twice

Jira takes no idempotency key. So the node creates only when `ctx.stepStarts` is 1 (or null, outside a run). A step
that has started before (a crash or timeout after it began) creates nothing and answers `{"status": "maybe_created"}`:
search the project (JQL) before creating it again. `timeout` is not retryable for that reason; `upstream_unavailable`
is, and its retry answers `maybe_created`.

## Use it

`examples/jira-bug-report.json` is ejected as `workflows/v1/jira-bug-report/jira-bug-report.json`: `POST /bugs/jira`
for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is `POST /rest/api/3/issue` on `kit/fake-http.ts`: a wrong token answers 401, an unknown project or an
empty summary 400 with `errors`, a description that is not ADF 400. A test scripts 403, 404, 429, 5xx or a dropped
connection. `tests/cases.test.ts` runs each node's `<name>.test.json` too.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and credentials
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "issue",
    "node": "jira/create-issue@1",
    "inputs": {
      "projectKey": "ENG",
      "issueType": "Bug",
      "summary": "${request.body.title}",
      "description": "${request.body.description}",
      "labels": [
        "from-app"
      ]
    },
    "connect": {
      "jira": "jira"
    }
  }
]
```

## More steps

`search-issues` takes JQL and needs a bound in it (`project = ENG`), as Jira refuses to list a whole site. Texts go in and
come out as plain text; the nodes write and read Atlassian Document Format. `transition-issue` takes the name of the
status or of the transition, as people see them on the board.

```json
{ "name": "searchIssues", "node": "jira/search-issues@1", "inputs": { "jql": "project = ENG", "limit": 10 }, "connect": { "jira": "jira" } }
```

```json
{ "name": "getIssue", "node": "jira/get-issue@1", "inputs": { "issueKey": "ENG-7" }, "connect": { "jira": "jira" } }
```

```json
{ "name": "updateIssue", "node": "jira/update-issue@1", "inputs": { "issueKey": "ENG-7", "summary": "New", "assigneeAccountId": null, "fields": { "customfield_1": 3 } }, "connect": { "jira": "jira" } }
```

```json
{ "name": "transitionIssue", "node": "jira/transition-issue@1", "inputs": { "issueKey": "ENG-7", "to": "done" }, "connect": { "jira": "jira" } }
```

```json
{ "name": "addComment", "node": "jira/add-comment@1", "inputs": { "issueKey": "ENG-7", "body": "Fixed\n\nThanks" }, "connect": { "jira": "jira" } }
```

```json
{ "name": "addAttachment", "node": "jira/add-attachment@1", "inputs": { "issueKey": "ENG-7", "filename": "a.txt", "contentBase64": "aGk=" }, "connect": { "jira": "jira" } }
```

```json
{ "name": "findUsers", "node": "jira/find-users@1", "inputs": { "query": "ada" }, "connect": { "jira": "jira" } }
```

```json
{ "name": "verifyWebhook", "node": "jira/verify-webhook@1", "inputs": { "signature": "${request.headers.x-hub-signature}", "body": "${request.rawBody}" }, "connect": { "jira": "jira" } }
```

## Changelog

### 0.2.0 - 2026-12-24

- `jira/search-issues@1`, `jira/get-issue@1`, `jira/update-issue@1`, `jira/transition-issue@1`, `jira/add-comment@1`, `jira/add-attachment@1`, `jira/find-users@1` and `jira/verify-webhook@1` (new connection field `webhookSecret`).

### 0.1.0 - 2026-12-20

- `jira/create-issue@1`: creates a Jira Cloud issue, the plain-text description sent as ADF; sends only on a step's first start.
