# circleci

Start CircleCI pipelines, follow their workflows, and rerun the ones that failed.

| Node | What it does | Effects |
|---|---|---|
| `circleci/run-pipeline@1` | Starts a project's pipeline on a branch or a tag. `{project, branch?, tag?, parameters?}` → `{status, id?, number?, state?}` | `circleci.run` |
| `circleci/get-pipeline@1` | Reads a pipeline's workflows, to know whether it passed. `{id}` → `{workflows, done, succeeded}` | none |
| `circleci/rerun-workflow@1` | Runs a workflow again, whole or from the jobs that failed. `{id, onlyFailed?}` → `{status, id?}` | `circleci.run` |

Errors are the catalog's common codes (STANDARD.md), the message in CircleCI's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`circleci`, provider `circleci`:

- `token`: A personal API token (secret); project tokens do not work on API v2.
- `apiBase`: Optional. Default https://circleci.com/api/v2; the tests point it at the fake.

```bash
blokctl connection add circleci --name circleci --field token=<token>
```

`project` is the project's slug as CircleCI shows it: `gh/acme/api`, `bb/acme/api` or `circleci/<org>/<project>`.

## Writing twice

CircleCI takes no idempotency key. So `run-pipeline`, `rerun-workflow` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "runPipeline", "node": "circleci/run-pipeline@1", "inputs": { "project": "gh/acme/api", "branch": "main", "parameters": { "deploy": true } }, "connect": { "circleci": "circleci" } }
```

```json
{ "name": "getPipeline", "node": "circleci/get-pipeline@1", "inputs": { "id": "p1" }, "connect": { "circleci": "circleci" } }
```

```json
{ "name": "rerunWorkflow", "node": "circleci/rerun-workflow@1", "inputs": { "id": "w1", "onlyFailed": true }, "connect": { "circleci": "circleci" } }
```

## Use it

`examples/circleci-run-pipeline.json` is ejected as `workflows/v1/circleci-run-pipeline/circleci-run-pipeline.json`: `POST /circleci/run-pipeline` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://circleci.com/docs/api/v2/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
