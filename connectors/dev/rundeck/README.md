# rundeck

Run Rundeck jobs with their options and see how they ended.

| Node | What it does | Effects |
|---|---|---|
| `rundeck/run-job@1` | Starts a job. `{jobId, options?, nodeFilter?, logLevel?, runAt?}` → `{status, execution?}` | `rundeck.run` |
| `rundeck/get-execution@1` | Reads how an execution is. `{id}` → `{execution, finished}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Rundeck's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`rundeck`, provider `rundeck`:

- `url`: Your Rundeck's address: https://rundeck.example.com.
- `token`: A user API token (secret).

```bash
blokctl connection add rundeck --name rundeck --field url=<url> --field token=<token>
```

## Writing twice

Rundeck takes no idempotency key. So `run-job` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_started"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "runJob", "node": "rundeck/run-job@1", "inputs": { "jobId": "j1", "options": { "env": "staging" } }, "connect": { "rundeck": "rundeck" } }
```

```json
{ "name": "getExecution", "node": "rundeck/get-execution@1", "inputs": { "id": 117 }, "connect": { "rundeck": "rundeck" } }
```

## Use it

`examples/rundeck-run-job.json` is ejected as `workflows/v1/rundeck-run-job/rundeck-run-job.json`: `POST /rundeck/run-job` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.rundeck.com/docs/api/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
