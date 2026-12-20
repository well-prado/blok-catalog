# linear

Creates Linear issues through the GraphQL API (`https://api.linear.app/graphql`).

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `linear/create-issue@1` | `issueCreate`: `{teamId, title, description?, priority?: 0-4, stateId?, assigneeId?, labelIds?, projectId?, parentId?, dueDate?}` → `{status: "created", id, identifier, url}` or `{status: "maybe_created"}` | `invalid_input` (empty title, a bad date, `INPUT_ERROR`), `unauthorized` (`AUTHENTICATION_ERROR`), `forbidden` (`FORBIDDEN`), `not_found` (an unknown team, state, label…), `provider_rejected` (`success: false`, an unknown error code), `quota_exceeded` (the plan's issue limit), `rate_limited` (`RATELIMITED` or 429), `upstream_unavailable` (5xx, no answer, a dropped connection), `timeout` | `linear.write` |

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

## Changelog

### 0.1.0 - 2026-12-20

- `linear/create-issue@1`: creates an issue through the GraphQL issueCreate mutation; sends only on a step's first start.
