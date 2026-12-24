# redis

Gets, sets, increments, lists and deletes keys, pushes to lists and publishes messages in Redis (or Valkey) with Bun's built-in client (`RedisClient` from `bun`): no package.

| Node | Implements | What it does | Errors | Effects |
|---|---|---|---|---|
| `redis/get@1` | `kv/get@1` | `GET`: `{key}` → `{found, value}`, `found: false` and `value: null` when the key is missing | `invalid_input`, `unauthorized`, `forbidden`, `conflict`, `upstream_unavailable` | none |
| `redis/set@1` | `kv/set@1` | `SET`: `{key, value, ttlSeconds?, onlyIfAbsent?}` → `{status: "set" \| "not_set" \| "maybe_set", ok}` (`not_set`: `onlyIfAbsent` and the key exists; `ok` is true only for `set`) | `invalid_input`, `unauthorized`, `forbidden`, `upstream_unavailable` | `redis.write` |
| `redis/incr@1` | `kv/incr@1` | `INCRBY`: `{key, by?, ttlSeconds?}` → `{status: "incremented" \| "maybe_incremented", value}` | `invalid_input`, `unauthorized`, `forbidden`, `conflict`, `upstream_unavailable` | `redis.write` |
| `redis/delete@1` | | `DEL`: `{keys}` → `{deleted}` | `invalid_input`, `unauthorized`, `forbidden`, `conflict`, `upstream_unavailable` | `redis.delete` |
| `redis/list-keys@1` | | `SCAN`: `{pattern, limit?}` → `{keys, truncated}` | `invalid_input`, `unauthorized`, `forbidden`, `conflict`, `upstream_unavailable` | none |
| `redis/push@1` | | `RPUSH`, or `LPUSH` with `start`: `{key, values, start?, keep?}` → `{status: "pushed" \| "maybe_pushed", length}` | `invalid_input`, `unauthorized`, `forbidden`, `conflict`, `upstream_unavailable` | `redis.write` |
| `redis/list-range@1` | | `LRANGE`: `{key, from?, to?}` → `{values, length}` | `invalid_input`, `unauthorized`, `forbidden`, `conflict`, `upstream_unavailable` | none |
| `redis/publish@1` | | `PUBLISH`: `{channel, message}` → `{status: "published" \| "maybe_published", receivers?}` | `invalid_input`, `unauthorized`, `forbidden`, `conflict`, `upstream_unavailable` | `redis.publish` |

Errors are the catalog's common codes (STANDARD.md), the message in Redis's words:

- `unauthorized`: a wrong password (`WRONGPASS`, `NOAUTH`). `forbidden`: an ACL user without the command (`NOPERM`).
- `conflict`: the key's state does not allow it: a key of another type (`WRONGTYPE`), a value that is not an integer.
- `invalid_input`: any other command error Redis answers.
- `upstream_unavailable` (retryable): no connection within 5 s, a dropped one, or a server that is loading, busy or
  failing over (`LOADING`, `BUSY`, `TRYAGAIN`, `MASTERDOWN`, `READONLY`, `CLUSTERDOWN`). A write that failed this way
  may still have happened.

`kv/set@1` takes any JSON `value`; `redis/set@1` stores strings, so a workflow that swaps providers passes text (JSON
as its string).

`incr` with `ttlSeconds` sets the expiry when the key has none (it was just created), in the same Lua script as the
`INCR`, so no crash between the two leaves a counter that never expires; later increments keep the window.

## Connection

`redis`, provider `redis`:

- `url`: `redis://:<password>@host:6379` (`rediss://` for TLS, `valkey://`, `valkeys://`; `redis://user:pass@...` for
  an ACL user). It never appears in an error; a URL the client cannot read is a configuration error (an unexpected
  500) that does not quote it.

```bash
blokctl connection add redis --name redis --field url=<redis url>
```

Each Bun worker keeps one client per URL and pipelines the requests it runs at once. The client does not reconnect by
itself (Bun's retries would hold a step for about 30 s): a dropped connection fails the request in flight with
`upstream_unavailable`, and the next call opens a new one.

## Writing twice

Redis takes no idempotency key, so:

- A plain `set` (no `onlyIfAbsent`) writes the same value again: it runs on every start of its step.
- `set` with `onlyIfAbsent` sets only when `ctx.stepStarts` is 1: a repeat would find the key its own earlier start
  set and wrongly answer `not_set`. A step that has started before answers `{"status": "maybe_set"}`; read the key
  with `get` to see what it holds.
- `incr` adds only when `ctx.stepStarts` is 1; a step that has started before reads the counter and answers
  `{"status": "maybe_incremented", "value": <now>}`: the earlier start may or may not have added.
- `push` and `publish` do the same: a step that has started before answers `maybe_pushed` or `maybe_published`.

## Steps

```json
{ "name": "recent", "node": "redis/push@1", "inputs": { "key": "recent:${auth.subject}", "values": ["${request.body.id}"], "start": true, "keep": 20 }, "connect": { "redis": "redis" } }
```

```json
{ "name": "cached", "node": "redis/get@1", "inputs": { "key": "profile:${auth.subject}" }, "connect": { "redis": "redis" } }
```

```json
{ "name": "lock", "node": "redis/set@1", "inputs": { "key": "lock:${request.body.orderId}", "value": "${auth.subject}", "ttlSeconds": 30, "onlyIfAbsent": true }, "connect": { "redis": "redis" } }
```

```json
{ "name": "count", "node": "redis/incr@1", "inputs": { "key": "hits:${auth.subject}", "by": 1, "ttlSeconds": 60 }, "connect": { "redis": "redis" } }
```

## Use it

`examples/redis-hit-counter.json` is ejected as `workflows/v1/redis-hit-counter/redis-hit-counter.json`: `POST /hits`
counts the signed-in caller's hits in a 60 s window, every error code given a status. It passes `blokctl check`, and
it ran under `blokctl dev` against the container below.

## Fake and tests

Redis speaks RESP, not HTTP, so `fake/server.ts` is not on `kit/fake-http.ts`: it starts a real `redis:7` in Docker
with a password, named `blokcat-redis-<random>`, on a random port of 127.0.0.1, and removes that one container when
the tests end. The tests need Docker.

```bash
bun test             # from this folder: one container for the whole file
bun run fake         # the container alone: prints the url to bind; Ctrl-C removes it
```

## Changelog

- 0.3.0: `redis/delete@1`, `redis/list-keys@1`, `redis/push@1`, `redis/list-range@1` and `redis/publish@1`.
- 0.2.0: catalog standard v1. Common error codes (`redis_refused` is now `invalid_input`, `unauthorized`,
  `forbidden` or `conflict`; `redis_unreachable` is `upstream_unavailable`). The nodes implement `kv/get@1`,
  `kv/set@1` and `kv/incr@1`: `get` also answers `found`, `set` answers `ok`, `incr` takes `by` and answers `value`
  with `maybe_incremented` too. A `<node>.test.json` beside each contract.
- 0.1.0: first release.
