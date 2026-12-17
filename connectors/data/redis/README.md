# redis

Gets, sets and increments keys in Redis (or Valkey) with Bun's built-in client (`RedisClient` from `bun`): no package.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `redis/get@1` | `GET`: `{key}` → `{value}`, `null` when the key is missing | `redis_refused`, `redis_unreachable` | none |
| `redis/set@1` | `SET`: `{key, value, ttlSeconds?, onlyIfAbsent?}` → `{status: "set" \| "not_set" \| "maybe_set"}` (`not_set`: `onlyIfAbsent` and the key exists) | `redis_refused`, `redis_unreachable` | `redis.write` |
| `redis/incr@1` | `INCR`: `{key, ttlSeconds?}` → `{status: "incremented", value}` or `{status: "maybe_incremented"}` | `redis_refused`, `redis_unreachable` | `redis.write` |

- `redis_refused`: Redis said no: a wrong password (`WRONGPASS`, `NOAUTH`), a key of another type (`WRONGTYPE`), a
  value that is not an integer, in Redis's words.
- `redis_unreachable`: no connection within 5 s, a dropped one, or a server that is loading, busy or failing over
  (`LOADING`, `BUSY`, `TRYAGAIN`, `MASTERDOWN`, `READONLY`, `CLUSTERDOWN`). A write that failed this way may still
  have happened.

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
`redis_unreachable`, and the next call opens a new one.

## Writing twice

Redis takes no idempotency key, so:

- A plain `set` (no `onlyIfAbsent`) writes the same value again: it runs on every start of its step.
- `set` with `onlyIfAbsent` sets only when `ctx.stepStarts` is 1: a repeat would find the key its own earlier start
  set and wrongly answer `not_set`. A step that has started before answers `{"status": "maybe_set"}`; read the key
  with `get` to see what it holds.
- `incr` adds only when `ctx.stepStarts` is 1; a step that has started before answers
  `{"status": "maybe_incremented"}`: the count may be one higher than the answers so far say.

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
