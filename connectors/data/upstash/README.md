# upstash

Get, set and increment keys in [Upstash Redis](https://upstash.com/docs/redis/features/restapi) over its REST API:
one HTTPS request per command, no connection to hold, so it fits serverless and scale-to-zero apps. The nodes
implement the kv family interfaces. (For a Redis you reach over TCP, use the `redis` connector.)

| Node | Implements | What it does | Effects |
|---|---|---|---|
| `upstash/get@1` | `kv/get@1` | `GET key`: `{key}` → `{found, value?}` | none |
| `upstash/set@1` | `kv/set@1` | `SET key value [EX ttlSeconds]`: `{key, value, ttlSeconds?}` → `{ok: true, status: "set", found: true, value}` | `upstash.write` |
| `upstash/incr@1` | `kv/incr@1` | `INCRBY key by` (by defaults to 1), and `EXPIRE key ttlSeconds` when the key has no expiry, in one `EVAL`: `{key, by?, ttlSeconds?}` → `{found: true, value}` | `upstash.write` |

Errors (the catalog's common codes): `invalid_input` (a command Redis refuses, such as `INCRBY` on text; an empty key,
refused before sending), `unauthorized` (401: a wrong token; or the connection lacks `url` or `token`), `forbidden`
(403, e.g. a read-only token on a write), `quota_exceeded` (the plan's daily request or other limit), `rate_limited`
(429), `upstream_unavailable` (a 5xx, a dropped connection, nothing listening), `timeout` (no answer in 10 s).
`rate_limited` and `upstream_unavailable` are retryable on every node; `timeout` on get and set only.

## Retries and incr

`get` only reads, and `set` leaves the same state when repeated, so a durable run may retry them on any passing
error. **`incr` is not idempotent on retry**: Upstash takes no idempotency key, and a step that runs again after its
`INCR` landed (a 5xx or a dropped connection after Redis acted, retried as `upstream_unavailable`) adds `by` again. That
is fine for a rate-limit window or a usage counter that may overcount by one; do not use it for anything that must
count exactly once (an invoice number, a stock level): keep those in the project database. A `timeout` on `incr` is
not retried, since the increment may have landed.

`ttlSeconds` on `incr` sets the expiry on the first increment only (when the key has none), so a window does not
slide with every hit; the `EVAL` runs `INCRBY` and `EXPIRE` together, so no failure between them leaves a counter that
never expires.

## Values

Values are strings, as Redis stores them. Store JSON with `JSON.stringify` in a step before `set` and parse it after
`get`. A key that holds another type (a hash, a list) makes `get` fail with `invalid_input` (`WRONGTYPE`).

## Connection

`upstash`, provider `upstash`:

- `url`: the database's REST URL from the Upstash console (`UPSTASH_REDIS_REST_URL`), e.g. `https://xxx.upstash.io`.
  It is the service's base URL itself, so there is no separate `apiBase`: the tests point `url` at the fake.
- `token`: the REST token (`UPSTASH_REDIS_REST_TOKEN`), sent as `Authorization: Bearer`. A read-only token serves
  `get` only.

```bash
blokctl connection add upstash --name upstash --field url=https://<db>.upstash.io --field token=<token>
```

## Use it

`examples/upstash-rate-limit.json` is ejected as `workflows/v1/upstash-rate-limit/upstash-rate-limit.json`: `POST
/usage/hit` counts the signed-in caller's hits in a one-minute window, every error code given a status.

## Fake and tests

`fake/server.ts` is the REST API's single-command route on `kit/fake-http.ts`: a wrong token answers 401
`Unauthorized`, a failing command 400 `{"error"}` in Redis's words. It knows `GET`, `SET` (with `EX`) and the `EVAL`
`incr` sends, which it emulates in TypeScript rather than running Lua: the script itself is checked only against a
real Upstash database. A test scripts 403, the quota error, 429, 5xx or a dropped connection; `timeout` is tested
with a fetch that throws a `TimeoutError`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and token, to bind as url and token
```

## Example step

From `examples/upstash-rate-limit.json`:

```json
{
  "name": "count",
  "node": "upstash/incr@1",
  "inputs": {
    "key": "hits:${auth.subject}",
    "ttlSeconds": 60
  },
  "connect": {
    "upstash": "upstash"
  }
}
```

## Changelog

- 0.1.0 (2026-12-20): first version, with `upstash/get@1`, `upstash/incr@1`, `upstash/set@1` (Plane CAT-16).
