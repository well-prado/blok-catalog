# jira

Creates Jira Cloud issues through the REST API v3.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `jira/create-issue@1` | `POST /rest/api/3/issue`: `{projectKey, summary, issueType? (Task), description?, labels?, priority?, assigneeAccountId?, parentKey?}` → `{status: "created", id, key, url}` or `{status: "maybe_created"}` | `invalid_input` (a bad key, empty summary, a 400 with Jira's field errors), `unauthorized` (401), `forbidden` (403), `not_found` (404), `rate_limited` (429, with Retry-After), `upstream_unavailable` (5xx, no answer, a dropped connection), `timeout` | `jira.write` |

`description` is plain text; the node sends it as Atlassian Document Format (API v3 takes nothing else): a paragraph
per block separated by a blank line, a hard break per line inside a block.

## Connection

`jira`, provider `jira`:

- `site`: `acme` for `https://acme.atlassian.net`.
- `email` and `apiToken`: the account's email and an API token (id.atlassian.com > Security > API tokens), sent as
  Basic `email:apiToken`. Never in an error message.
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

## Changelog

### 0.1.0 - 2026-12-20

- `jira/create-issue@1`: creates a Jira Cloud issue, the plain-text description sent as ADF; sends only on a step's first start.
