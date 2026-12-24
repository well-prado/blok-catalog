# travis-ci

Start Travis CI builds, list them and restart them.

| Node | What it does | Effects |
|---|---|---|
| `travis-ci/start-build@1` | Asks for a build of a repository's branch. `{repo, branch?, message?, config?}` → `{status, requestId?}` | `travis.build` |
| `travis-ci/list-builds@1` | Lists a repository's builds, the newest first. `{repo, branch?, state?, limit?, offset?}` → `{builds}` | none |
| `travis-ci/restart-build@1` | Runs a build that has ended again. `{id}` → `{status}` | `travis.build` |

Errors are the catalog's common codes (STANDARD.md), the message in Travis CI's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`travis-ci`, provider `travis-ci`:

- `token`: An API token from the Travis CI settings or `travis token` (secret).
- `apiBase`: Optional. Default https://api.travis-ci.com; the tests point it at the fake.

```bash
blokctl connection add travis-ci --name travis-ci --field token=<token>
```

## Writing twice

Travis CI takes no idempotency key. So `start-build`, `restart-build` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "startBuild", "node": "travis-ci/start-build@1", "inputs": { "repo": "acme/api", "branch": "main" }, "connect": { "travis-ci": "travis-ci" } }
```

```json
{ "name": "listBuilds", "node": "travis-ci/list-builds@1", "inputs": { "repo": "acme/api", "branch": "main" }, "connect": { "travis-ci": "travis-ci" } }
```

```json
{ "name": "restartBuild", "node": "travis-ci/restart-build@1", "inputs": { "id": "5" }, "connect": { "travis-ci": "travis-ci" } }
```

## Use it

`examples/travis-ci-start-build.json` is ejected as `workflows/v1/travis-ci-start-build/travis-ci-start-build.json`: `POST /travis-ci/start-build` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.travis-ci.com) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
