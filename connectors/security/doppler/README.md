# doppler

Read secrets from [Doppler](https://docs.doppler.com/reference/api) at run time: one secret's value, or a whole config
at once. Use it when a workflow needs a value Doppler holds that cannot be a fixed connection field: a per-tenant key,
a secret rotated in Doppler that the app must pick up without a redeploy, a config handed to another system.

For the secrets the app's own nodes use (an API key for Stripe, a database URL), keep using connections (`blokctl
connection add`) or the deploy's environment, which Doppler can fill with its CLI or integrations: a node reads a
secret from `ctx.connections`, never from another node's output.

| Node | What it does | Effects |
|---|---|---|
| `doppler/get-secret@1` | `GET /v3/configs/config/secret?name=`: `{name, project?, config?}` → `{name, value}` | none |
| `doppler/download@1` | `GET /v3/configs/config/secrets/download?format=json`: `{names?, includeDopplerVars?, project?, config?}` → `{secrets, count, missing?}` | none |

`value` is the secret's computed value (references like `${API_HOST}` resolved). `download` answers `{NAME: value}`
without Doppler's `DOPPLER_PROJECT`, `DOPPLER_CONFIG` and `DOPPLER_ENVIRONMENT` unless `includeDopplerVars`; with
`names`, only those, and the names the config lacks in `missing`.

## Redact the outputs

**`value` (get-secret) and `secrets` (download) hold secrets.** BLOK hides `password`, `token` and the like from logs
and the Studio run API by key name, but not these: add them to the app's `blok.json`:

```json
{ "redact": ["value", "secrets"] }
```

Then never return them in a workflow's `result`, never put them in a log line or a queued job's payload, and pass them
only to the step that needs them. The journal keeps a durable run's values for replay until the run ends (ADR 0030).

## Errors

The catalog's common codes, with Doppler's own words (`messages`) and never a token or a value: `invalid_input` (a
name that is not letters, digits and `_`; `project` without `config` or the reverse; a 400), `unauthorized` (401: a
wrong or revoked token, or none), `forbidden` (403: the token may not read this config), `not_found` (an unknown secret,
project or config), `rate_limited` (429), `upstream_unavailable` (a 5xx, a dropped connection), `timeout` (10 s). Both
nodes only read, so `rate_limited`, `upstream_unavailable` and `timeout` are retryable.

## Connection

`doppler`, provider `doppler`:

- `token` (secret): a **service token** (`dp.st.<config>...`, Project → Config → Access), read-only and scoped to one
  config, so `project` and `config` are not needed. A service-account token works too, with `project` and `config` on
  each step.
- `apiBase`: optional, default `https://api.doppler.com` (the tests point it at the fake).

```bash
blokctl connection add doppler --name doppler --field token=<dp.st....>
```

## Use it

`examples/doppler-tenant-key.json` is ejected as `workflows/v1/doppler-tenant-key/doppler-tenant-key.json`: an
internal `GET /internal/tenants/:id/key-check` that reads `TENANT_<ID>_API_KEY` and answers its name and a masked form
(`text/mask@1`), never the value.

## Fake and tests

`fake/server.ts` is one Doppler config on `kit/fake-http.ts`: one secret, the JSON download with Doppler's own
variables, `${REF}` computation, and Doppler's `{messages, success: false}` errors. A test scripts 400, 403, 429, a 5xx
or a dropped connection, and checks no message carries the token or a secret's value; `timeout` is tested with a fetch
that throws a `TimeoutError`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and token
```

## Example step

From `examples/doppler-tenant-key.json`:

```json
{
  "name": "key",
  "node": "doppler/get-secret@1",
  "inputs": { "name": "TENANT_${request.params.id}_API_KEY" },
  "connect": { "doppler": "doppler" }
}
```

## Changelog

- 0.1.0 (2026-12-21): first version, with `doppler/get-secret@1` and `doppler/download@1` (Plane CLOUD-186).
