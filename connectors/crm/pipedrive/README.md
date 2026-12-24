# pipedrive

Finds, creates and updates people, organizations, deals, activities and notes in Pipedrive CRM through the API v2 (notes
through v1, where they still live).

| Node | What it does | Effects |
|---|---|---|
| `pipedrive/upsert-person@1` | `GET /api/v2/persons/search` (`fields=email`, `exact_match=true`), then `PATCH /api/v2/persons/{id}` or `POST /api/v2/persons`: `{email, name?, phone?, orgId?, ownerId?, fields?}` → `{status: "created" \| "updated" \| "existing", personId, name}` | `pipedrive.write` |
| `pipedrive/create-deal@1` | `POST /api/v2/deals`: `{title, value?, currency?, personId?, orgId?, pipelineId?, stageId?, ownerId?, status?, expectedCloseDate?, fields?}` → `{status: "created" \| "maybe_created", title, dealId?, pipelineId?, stageId?, addTime?}` | `pipedrive.write` |
| `pipedrive/search@1` | Finds deals, people, organizations, products or leads by any of their text. `{term, types?, fields?, exact?, limit?, cursor?}` → `{items, cursor}` | none |
| `pipedrive/list-deals@1` | Lists deals by status, stage, person or when they last changed. `{status?, pipelineId?, stageId?, personId?, orgId?, ownerId?, updatedSince?, limit?, cursor?}` → `{deals, cursor}` | none |
| `pipedrive/get-deal@1` | Reads a deal. `{dealId}` → `{dealId, title, status, value, currency, personId, orgId, pipelineId, stageId, ownerId, addTime, updateTime, customFields}` | none |
| `pipedrive/update-deal@1` | Moves a deal to another stage, wins or loses it, or changes its fields. Only what is given changes. `{dealId, title?, stageId?, status?, lostReason?, value?, currency?, personId?, orgId?, ownerId?, expectedCloseDate?, fields?}` → `{dealId, title, status, value, currency, personId, orgId, pipelineId, stageId, ownerId, addTime, updateTime, customFields}` | `pipedrive.write` |
| `pipedrive/create-organization@1` | Adds a company. `{name, ownerId?, address?, website?, fields?}` → `{status, orgId?}` | `pipedrive.write` |
| `pipedrive/create-activity@1` | Schedules a call, meeting, task or email with a person or about a deal. `{subject, type?, dueDate?, dueTime?, duration?, dealId?, personId?, orgId?, ownerId?, note?, done?}` → `{status, activityId?}` | `pipedrive.write` |
| `pipedrive/complete-activity@1` | Marks an activity done, or not done again. `{activityId, done?, note?}` → `{activityId, subject, type, done, dueDate, dueTime, dealId, personId, orgId, ownerId, note}` | `pipedrive.write` |
| `pipedrive/list-activities@1` | Lists activities, the first due first. `{done?, dealId?, personId?, orgId?, ownerId?, updatedSince?, limit?, cursor?}` → `{activities, cursor}` | none |
| `pipedrive/add-note@1` | Writes a note on a deal, a person, an organization or a lead. `{content, dealId?, personId?, orgId?, leadId?, pinned?}` → `{status, noteId?}` | `pipedrive.write` |

`fields` holds custom fields by their API key (the 40-character hash Pipedrive shows in the field's settings);
a key of any other shape goes as one of the record's own fields (`job_title`, `visible_to`).

Errors, the catalog's common codes: `invalid_input` (an input the node refuses before sending, or a Pipedrive 400:
an unknown owner or person), `unauthorized` (401: a wrong or revoked token), `forbidden` (403), `quota_exceeded`
(402: the plan's limit), `provider_rejected` (any other 4xx), `rate_limited` (429, with `Retry-After`),
`upstream_unavailable` (a 5xx, a refused or dropped connection), `timeout` (no answer in 15 s). `rate_limited` and
`upstream_unavailable` are retryable.

## Connection

`pipedrive`, provider `pipedrive`:

- `apiToken`: a personal API token (Settings > Personal preferences > API). It travels only in the
  `x-api-token` header and never appears in an error.
- `companyDomain` (optional): `acme` for `https://acme.pipedrive.com`.
- `apiBase` (optional): overrides the base; default `https://api.pipedrive.com`. The tests point it at the fake.

```bash
blokctl connection add pipedrive --name pipedrive --field apiToken=<token> --field companyDomain=<acme>
```

## Writing twice

Pipedrive takes no idempotency key.

- `upsert-person` searches before it writes, so a retried step finds the person its first start created and updates
  them. Pipedrive's search index can lag a few seconds behind a create: a retry within that window may create a
  second person.
- `create-deal` creates only when `ctx.stepStarts` is 1 (or outside a run). A step that has started before (a crash
  or a timeout after it began) creates nothing and answers `{"status": "maybe_created", "title"}`: the workflow
  decides whether to look the deal up or create it again. A `timeout` also means the deal may exist.

## Use it

`examples/pipedrive-lead.json` is ejected as `workflows/v1/pipedrive-lead/pipedrive-lead.json`: `POST
/crm/pipedrive/lead` for a signed-in caller, rate limited, every error code given a status; it upserts the person and
opens a deal linked to them.

## Fake and tests

`fake/server.ts` is Pipedrive's persons search/create/update and deals create on `kit/fake-http.ts`, with its
`{success, data}` / `{success: false, error, errorCode}` answers: a wrong token answers 401, a person without a name
400, a deal for an unknown person 400; a test scripts 402, 403, 429, 5xx or a dropped connection. Each node also
carries `<name>.test.json` for `blokctl test` (cases that need no network).

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and token, to bind as apiBase and apiToken
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "person",
    "node": "pipedrive/upsert-person@1",
    "inputs": {
      "email": "${request.body.email}",
      "name": "${request.body.name}"
    },
    "connect": {
      "pipedrive": "pipedrive"
    }
  },
  {
    "name": "deal",
    "node": "pipedrive/create-deal@1",
    "inputs": {
      "title": "${request.body.dealTitle}",
      "personId": "${person.personId}"
    },
    "connect": {
      "pipedrive": "pipedrive"
    }
  }
]
```

## More steps

```json
{ "name": "search", "node": "pipedrive/search@1", "inputs": { "term": "ana", "types": [ "person", "deal" ] }, "connect": { "pipedrive": "pipedrive" } }
```

```json
{ "name": "listDeals", "node": "pipedrive/list-deals@1", "inputs": { "status": [ "open" ], "stageId": 2 }, "connect": { "pipedrive": "pipedrive" } }
```

```json
{ "name": "getDeal", "node": "pipedrive/get-deal@1", "inputs": { "dealId": 7 }, "connect": { "pipedrive": "pipedrive" } }
```

```json
{ "name": "updateDeal", "node": "pipedrive/update-deal@1", "inputs": { "dealId": 7, "status": "won" }, "connect": { "pipedrive": "pipedrive" } }
```

```json
{ "name": "createOrganization", "node": "pipedrive/create-organization@1", "inputs": { "name": "Blok", "address": "Av. Paulista, 1000" }, "connect": { "pipedrive": "pipedrive" } }
```

```json
{ "name": "createActivity", "node": "pipedrive/create-activity@1", "inputs": { "subject": "Call Ana", "type": "call", "dueDate": "2027-01-10", "dealId": 7, "personId": 1 }, "connect": { "pipedrive": "pipedrive" } }
```

```json
{ "name": "completeActivity", "node": "pipedrive/complete-activity@1", "inputs": { "activityId": 3 }, "connect": { "pipedrive": "pipedrive" } }
```

```json
{ "name": "listActivities", "node": "pipedrive/list-activities@1", "inputs": { "done": false, "ownerId": 9 }, "connect": { "pipedrive": "pipedrive" } }
```

```json
{ "name": "addNote", "node": "pipedrive/add-note@1", "inputs": { "content": "Wants a demo", "dealId": 7, "pinned": true }, "connect": { "pipedrive": "pipedrive" } }
```

## Changelog

### 0.3.0 - 2026-12-24

- `pipedrive/search@1`, `pipedrive/list-deals@1`, `pipedrive/get-deal@1`, `pipedrive/update-deal@1`, `pipedrive/create-organization@1`, `pipedrive/create-activity@1`, `pipedrive/complete-activity@1`, `pipedrive/list-activities@1` and `pipedrive/add-note@1`.

### 0.2.0 - 2026-12-24

- The nodes call Pipedrive's API v2: v1's persons and deals have been out of support since August 1, 2026 (CAT-74).
  Inputs and outputs are the same, but `addTime` is now ISO 8601.

### 0.1.0 - 2026-12-20

- First release: `pipedrive/upsert-person@1` and `pipedrive/create-deal@1` (CAT-21).
