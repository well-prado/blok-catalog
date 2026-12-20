# ipinfo

Looks up where an IP address is with IPinfo.

| Node | What it does | Effects |
|---|---|---|
| `ipinfo/lookup@1` | `GET /{ip}`: `{ip}` (IPv4 or IPv6) → `{ip, bogon, hostname?, city?, region?, country?, postal?, loc?, lat?, lng?, org?, timezone?}`. `loc` is IPinfo's `"lat,lng"`, also split into numbers. A private, loopback or reserved address answers `{ip, bogon: true}`. The fields your plan does not include are left out. | `ipinfo.read` |

Errors (common codes): `invalid_input` (not an IP address, refused before sending; IPinfo's 404 `Wrong ip`),
`unauthorized` (401, or 403 about the token: a wrong or missing token), `forbidden` (403 for anything else, such as an
endpoint your plan lacks), `quota_exceeded` (429 naming the monthly limit or the plan: it does not come back by
itself), `rate_limited` (any other 429, with `Retry-After`), `upstream_unavailable` (5xx, no answer, a dropped
connection), `timeout` (no answer in 10 s). `rate_limited`, `upstream_unavailable` and `timeout` are retryable.

## Connection

`ipinfo`, provider `ipinfo`:

- `token`: an IPinfo access token. It travels only in the `Authorization: Bearer` header, never in the URL, and
  never appears in an error.
- `apiBase` (optional): default `https://ipinfo.io`; the tests point it at the fake.

```bash
blokctl connection add ipinfo --name ipinfo --field token=<token>
```

## Calling twice

The node only reads: a retry repeats a lookup and nothing else, so `timeout` is retryable too. An IP's place changes
rarely; cache it in your database if you look the same address up often.

## Use it

`examples/ipinfo-whereami.json` is ejected as `workflows/v1/ipinfo-whereami/ipinfo-whereami.json`: `GET
/geo/whereami` looks up the signed-in caller's `${request.ip}`. Rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is `GET /{ip}` on `kit/fake-http.ts`: a wrong token answers 403 `Unknown token`, `8.8.8.8` and
`2804:14c::1` known places, a private address `{ip, bogon: true}`, other IPs a made-up place, anything else 404
`Wrong ip`. A test scripts 401, 403, 429 (monthly and per-second), 5xx or a dropped connection. `lookup.test.json`
holds the cases `blokctl test` runs without the network.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and token
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "where",
    "node": "ipinfo/lookup@1",
    "inputs": {
      "ip": "${request.ip}"
    },
    "connect": {
      "ipinfo": "ipinfo"
    }
  }
]
```

## Changelog

### 0.1.0 - 2026-12-20

- First version: `ipinfo/lookup@1` (GET /{ip}: country, region, city, loc, org, time zone; bogon for reserved addresses).
