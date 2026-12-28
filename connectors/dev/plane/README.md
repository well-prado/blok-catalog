# plane

Creates work items (issues) in Plane, comments on them and changes their state, through Plane's public API v1. Works
with Plane Cloud and a self-hosted Plane.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `plane/create-issue@1` | `POST /api/v1/workspaces/{slug}/projects/{projectId}/issues/`: `{workspaceSlug, projectId, name, description? \| descriptionHtml?, state?, labels?, assignees?, priority?, parent?, startDate?, targetDate?, externalId?, externalSource?}` → `{status: "created" \| "existing", id, sequenceId?, externalId}` | `invalid_input` (an id that is not a UUID, a bad date, a 400), `unauthorized` (401), `forbidden` (403), `not_found` (404: workspace, project, state…), `conflict` (a 409 with no external id of ours), `rate_limited` (429), `upstream_unavailable` (5xx, no answer, a dropped connection), `timeout` | `plane.write` |
| `plane/comment@1` | `POST .../issues/{issueId}/comments/`: `{workspaceSlug, projectId, issueId, text? \| commentHtml?, access?, externalId?, externalSource?}` → `{status: "created" \| "existing", id, externalId}` | same | `plane.write` |
| `plane/set-state@1` | `GET .../states/`, `GET .../issues/{issueId}/`, `PATCH .../issues/{issueId}/`: `{workspaceSlug, projectId, issueId, state}` → `{status: "updated" \| "unchanged", id, stateId, state}` | same (`not_found` on unknown state name lists the project's existing states) | `plane.write` |

The project, labels, assignees and parent go by id (UUID), as the API takes them; `plane/create-issue@1` takes `state`
by UUID, while `plane/set-state@1` takes a state name (case-insensitive, e.g. `"In Progress"`, `"Done"`) or UUID. Plain
`description` and `text` are escaped and sent as HTML paragraphs.

## Connection

`plane`, provider `plane`:

- `apiKey`: an API key (Profile settings > Personal access tokens), sent as `X-API-Key`. Never in an error message.
- `apiBase`: default `https://api.plane.so` (Plane Cloud). A self-hosted Plane must set it to its own URL.

```bash
blokctl connection add plane --name plane --field apiKey=<plane_api_...>
blokctl connection add plane --name plane --field apiKey=<key> --field apiBase=https://plane.example.com   # self-hosted
```

## Sending twice

Plane takes `external_id` and `external_source` on issues and comments, and refuses a second object with the same pair
with a 409 that names the first (`{"error": "... already exists", "id"}`). `plane/create-issue@1` and `plane/comment@1`
send `externalId` (else `ctx.stepKey`) and `externalSource` (else `blok`), so a step retried after a timeout or a 5xx,
or replayed after a crash, answers `{"status": "existing", "id"}` instead of making a second one. That makes `timeout`
and `upstream_unavailable` safe to retry. When Plane's 409 carries no id, `existing` comes without `id`. Outside a run,
with no `externalId`, no external id is sent and a 409 is a `conflict`.

`plane/set-state@1` reads the project's states and the work item's current state before patching: if the work item is
already in that state, no `PATCH` is sent and it answers `{"status": "unchanged", ...}`, so repeating or retrying the
step never causes a double effect.

Plane is renaming issues to work items; this version calls the `/issues/` endpoints of API v1.

## Use it

`examples/plane-feedback.json` is ejected as `workflows/v1/plane-feedback/plane-feedback.json`: `POST /feedback/plane`
for a signed-in caller, rate limited, every error code given a status: it creates the work item, then comments on it.
The workspace and project come from `BLOK_PUBLIC_PLANE_WORKSPACE` and `BLOK_PUBLIC_PLANE_PROJECT_ID` (ids, not secrets).

## Fake and tests

`fake/server.ts` serves all endpoints on `kit/fake-http.ts`: a wrong key answers 401, an unknown project or issue 404, a
missing name, comment or unknown state id 400, a second issue or comment with the same external id 409 with the first
one's id, and seeded project states (`Backlog`, `Todo`, `In Progress`, `Done`, `Cancelled`) for `GET .../states/`,
`GET .../issues/{issueId}/` and `PATCH .../issues/{issueId}/`. A test scripts 403, 429, 5xx or a dropped connection.
`tests/cases.test.ts` runs each node's `<name>.test.json` too.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, key, project and a seeded issue
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "issue",
    "node": "plane/create-issue@1",
    "inputs": {
      "workspaceSlug": "${env.BLOK_PUBLIC_PLANE_WORKSPACE}",
      "projectId": "${env.BLOK_PUBLIC_PLANE_PROJECT_ID}",
      "name": "${request.body.title}",
      "description": "${request.body.description}",
      "priority": "medium"
    },
    "connect": {
      "plane": "plane"
    }
  },
  {
    "name": "note",
    "node": "plane/comment@1",
    "inputs": {
      "workspaceSlug": "${env.BLOK_PUBLIC_PLANE_WORKSPACE}",
      "projectId": "${env.BLOK_PUBLIC_PLANE_PROJECT_ID}",
      "issueId": "${issue.id}",
      "text": "Sent from the app by ${auth.subject}."
    },
    "connect": {
      "plane": "plane"
    }
  },
  {
    "name": "close",
    "node": "plane/set-state@1",
    "inputs": {
      "workspaceSlug": "${env.BLOK_PUBLIC_PLANE_WORKSPACE}",
      "projectId": "${env.BLOK_PUBLIC_PLANE_PROJECT_ID}",
      "issueId": "${issue.id}",
      "state": "Done"
    },
    "connect": {
      "plane": "plane"
    }
  }
]
```

## Changelog

### 0.2.0 - 2026-12-28

- `plane/set-state@1`: move a work item to another state by name (case-insensitive) or UUID, listing the project's existing states when unknown and skipping `PATCH` when the work item is already in that state.

### 0.1.0 - 2026-12-20

- `plane/create-issue@1` and `plane/comment@1`: create a work item and comment on it through the Plane API v1, with ctx.stepKey as external_id so a retry finds the first one.
