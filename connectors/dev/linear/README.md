# linear

Creates Linear issues through the GraphQL API (`https://api.linear.app/graphql`).

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `linear/create-issue@1` | `issueCreate`: `{teamId, title, description?, priority?: 0-4, stateId?, assigneeId?, labelIds?, projectId?, parentId?, dueDate?}` → `{status: "created", id, identifier, url}` or `{status: "maybe_created"}` | `invalid_input` (empty title, a bad date, `INPUT_ERROR`), `unauthorized` (`AUTHENTICATION_ERROR`), `forbidden` (`FORBIDDEN`), `not_found` (an unknown team, state, label…), `provider_rejected` (`success: false`, an unknown error code), `quota_exceeded` (the plan's issue limit), `rate_limited` (`RATELIMITED` or 429), `upstream_unavailable` (5xx, no answer, a dropped connection), `timeout` | `linear.write` |
| `linear/get-issue@1` | Reads an issue by its id or its key. `{issueId}` → `{id, identifier, title, description, url, state, stateType, priority, assignee, team, project, labels, dueDate, createdAt, updatedAt}` | the common codes | none |
| `linear/list-issues@1` | Lists issues by team, state, assignee, label, words or when they changed, the last changed first. `{team?, stateTypes?, assigneeEmail?, label?, text?, updatedAfter?, limit?, cursor?}` → `{issues, cursor}` | the common codes | none |
| `linear/update-issue@1` | Moves an issue to another state, gives it to someone, or changes its text. Only what is given changes. `{issueId, title?, description?, stateId?, assigneeId?, priority?, projectId?, addLabelIds?, removeLabelIds?, dueDate?}` → `{id, identifier, title, description, url, state, stateType, priority, assignee, team, project, labels, dueDate, createdAt, updatedAt}` | the common codes | `linear.write` |
| `linear/add-comment@1` | Comments on an issue, or answers a comment. `{issueId, body, replyTo?}` → `{status, commentId?, url?}` | the common codes | `linear.write` |
| `linear/list-teams@1` | Lists the teams with their states: the ids other nodes take. `{}` → `{teams}` | the common codes | none |
| `linear/verify-webhook@1` | Checks the Linear-Signature of a webhook (5 minutes at most) and answers its event, parsed. `{signature, body}` → `{type, action, event}` | the common codes | none |

GraphQL errors arrive in the body's `errors`, with HTTP 200 or 400; the node reads `extensions.code` (then
`extensions.type` and the message) to pick the code, and gives `userPresentableMessage` as the message.

## Connection

`linear`, provider `linear`:

- `apiKey`: a personal API key, sent as `Authorization: <key>`. Or `accessToken`: an OAuth token, sent as Bearer.
  Neither ever appears in an error message.
- `apiBase` (optional): the fake in tests. Default `https://api.linear.app`.

```bash
blokctl connection add linear --name linear --field apiKey=<lin_api_...>
```

## Sending twice

The node sends no idempotency key. So it creates only when `ctx.stepStarts` is 1 (or null, outside a run). A step that
has started before (a crash or timeout after it began) creates nothing and answers `{"status": "maybe_created"}`: look
the issue up in Linear before creating it again. `timeout` is not retryable for that reason; `upstream_unavailable` is,
and its retry answers `maybe_created`. (Linear's `IssueCreateInput` takes a client-chosen `id`; a later version could
derive one from `ctx.stepKey` and read the issue back on a retry.)

## Use it

`examples/linear-bug-report.json` is ejected as `workflows/v1/linear-bug-report/linear-bug-report.json`: `POST /bugs`
for a signed-in caller, rate limited, every error code given a status. The team id comes from
`BLOK_PUBLIC_LINEAR_TEAM_ID` (an id, not a secret).

## Fake and tests

`fake/server.ts` is `/graphql` answering `issueCreate` on `kit/fake-http.ts`: a wrong key gets `AUTHENTICATION_ERROR`,
an unknown team `Entity not found: Team`, a missing title `INPUT_ERROR`, all with HTTP 400. A test scripts
`FORBIDDEN`, `RATELIMITED`, `USAGE_LIMIT_EXCEEDED`, `success: false`, 429, 5xx or a dropped connection.
`tests/cases.test.ts` runs each node's `<name>.test.json` too.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "issue",
    "node": "linear/create-issue@1",
    "inputs": {
      "teamId": "${env.BLOK_PUBLIC_LINEAR_TEAM_ID}",
      "title": "${request.body.title}",
      "description": "${request.body.description}",
      "priority": 3
    },
    "connect": {
      "linear": "linear"
    }
  }
]
```

## More steps

`webhookSecret` (optional) is the connection field with the webhook's signing secret, needed by `verify-webhook`.

```json
{ "name": "getIssue", "node": "linear/get-issue@1", "inputs": { "issueId": "ENG-12" }, "connect": { "linear": "linear" } }
```

```json
{ "name": "listIssues", "node": "linear/list-issues@1", "inputs": { "team": "ENG", "stateTypes": [ "started" ] }, "connect": { "linear": "linear" } }
```

```json
{ "name": "updateIssue", "node": "linear/update-issue@1", "inputs": { "issueId": "ENG-12", "stateId": "s1" }, "connect": { "linear": "linear" } }
```

```json
{ "name": "addComment", "node": "linear/add-comment@1", "inputs": { "issueId": "ENG-12", "body": "Done" }, "connect": { "linear": "linear" } }
```

```json
{ "name": "listTeams", "node": "linear/list-teams@1", "inputs": {}, "connect": { "linear": "linear" } }
```

```json
{ "name": "verifyWebhook", "node": "linear/verify-webhook@1", "inputs": { "signature": "${request.headers.linear-signature}", "body": "${request.rawBody}" }, "connect": { "linear": "linear" } }
```

## Changelog

### 0.2.0 - 2026-12-24

- `linear/get-issue@1`, `linear/list-issues@1`, `linear/update-issue@1`, `linear/add-comment@1`, `linear/list-teams@1` and `linear/verify-webhook@1` (new connection field `webhookSecret`).

### 0.1.0 - 2026-12-20

- `linear/create-issue@1`: creates an issue through the GraphQL issueCreate mutation; sends only on a step's first start.
