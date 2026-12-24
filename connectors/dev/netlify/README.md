# netlify

Build and roll back Netlify sites, list their deploys and read their form submissions.

| Node | What it does | Effects |
|---|---|---|
| `netlify/start-build@1` | Builds a site again, for production or for one branch. `{siteId, branch?, clearCache?, title?}` → `{status, id?, deployId?}` | `netlify.build` |
| `netlify/list-deploys@1` | Lists a site's deploys, the newest first. `{siteId, branch?, state?, production?, limit?, page?}` → `{deploys}` | none |
| `netlify/restore-deploy@1` | Publishes an earlier deploy again, e.g. to undo a bad release. `{siteId, deployId}` → `{deploy}` | `netlify.publish` |
| `netlify/list-submissions@1` | Lists what people sent through a site's forms. `{siteId, limit?, page?}` → `{submissions}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Netlify's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`netlify`, provider `netlify`:

- `token`: A personal access token (secret).
- `apiBase`: Optional. Default https://api.netlify.com/api/v1; the tests point it at the fake.

```bash
blokctl connection add netlify --name netlify --field token=<token>
```

## Writing twice

Netlify takes no idempotency key. So `start-build` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "startBuild", "node": "netlify/start-build@1", "inputs": { "siteId": "s1", "clearCache": true }, "connect": { "netlify": "netlify" } }
```

```json
{ "name": "listDeploys", "node": "netlify/list-deploys@1", "inputs": { "siteId": "s1", "production": true }, "connect": { "netlify": "netlify" } }
```

```json
{ "name": "restoreDeploy", "node": "netlify/restore-deploy@1", "inputs": { "siteId": "s1", "deployId": "d1" }, "connect": { "netlify": "netlify" } }
```

```json
{ "name": "listSubmissions", "node": "netlify/list-submissions@1", "inputs": { "siteId": "s1" }, "connect": { "netlify": "netlify" } }
```

## Use it

`examples/netlify-start-build.json` is ejected as `workflows/v1/netlify-start-build/netlify-start-build.json`: `POST /netlify/start-build` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://open-api.netlify.com) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
