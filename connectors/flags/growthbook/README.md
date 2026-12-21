# growthbook

Evaluate [GrowthBook](https://docs.growthbook.io/lib/build-your-own) feature flags server-side in a workflow: a step
asks for one feature for the user's attributes and branches on `on` or uses `value`. The node fetches the SDK
connection's features itself (the same endpoint GrowthBook's SDKs poll) and evaluates them the way GrowthBook's SDKs do,
so a flag flipped in GrowthBook reaches the app within a minute, with no SDK in the app.

| Node | What it does | Effects |
|---|---|---|
| `growthbook/evaluate@1` | `{feature, attributes?, default?}` → `{feature, value, on, source, ruleId?, experimentKey?, variationId?, inExperiment?}` | none |

`source` says what decided: `defaultValue` (no rule matched), `force` (a force rule or a percentage rollout),
`experiment` (the user was bucketed into an experiment; `experimentKey` and `variationId` say where, so send your own
exposure event), `unknownFeature` (no such feature: `value` is your `default`) or `unsupported` (see below).

## What is evaluated

Written from GrowthBook's public SDK specification and checked against vectors from its SDK test suite (`tests/`):

- **Hashing**: FNV-1a 32-bit, hash versions 1 and 2, on `hashAttribute` (default `id`) and `seed` (default the
  feature key, or the experiment key); a missing or empty hash attribute skips the rule, as the SDKs do.
- **Force rules**: `condition`, then `range` or `coverage` (a percentage rollout: included when the hash is below
  `coverage`).
- **Experiment rules**: `variations` with `weights`, `coverage` or explicit `ranges`, `condition`, and `meta`
  passthrough variations (holdouts).
- **Conditions**: plain equality (a missing attribute equals `null`), nested attributes (`"a.b"`), `$eq`, `$ne`,
  `$in`, `$nin` (an array attribute matches when any element does), `$exists`, `$gt`, `$gte`, `$lt`, `$lte` (number
  with number, string with string), `$and`, `$or`, `$nor`, `$not`.
- **Encrypted features**: AES-CBC with the SDK connection's `decryptionKey`.

**Not evaluated**: prerequisites (`parentConditions`), `filters` and `namespace`, saved groups (`$inGroup`), sticky
bucketing, contextual bandits, forced variations, and any other condition operator (`$regex`, `$elemMatch`, `$size`,
`$all`, `$type`, version comparisons, ...). When the walk reaches a rule that needs one of these, the node does not
guess: it answers your `default` (or `null`) with `source: "unsupported"` and that rule's `ruleId`. A rule placed
before it that already matched still decides. Keep flags that need those features on GrowthBook's own SDK.

## Caching

The features are kept 60 seconds per connection (in the worker's memory), so many evaluations cost one request a
minute. A change in GrowthBook reaches the app within that minute.

Errors (the catalog's common codes): `invalid_input` (a blank feature key, attributes that are not an object),
`unauthorized` (no `clientKey`, a key GrowthBook does not know (400/401/403/404), encrypted features without a
`decryptionKey` or with the wrong one), `rate_limited` (429), `upstream_unavailable` (a 5xx, a dropped connection),
`timeout` (10 s). The node only reads, so the last three are retryable.

## Connection

`growthbook`, provider `growthbook`:

- `clientKey`: the SDK connection's client key (`sdk-...`). It is public (browsers use it too).
- `apiHost`: optional, default `https://cdn.growthbook.io`; your own host for a self-hosted GrowthBook (the tests point
  it at the fake).
- `decryptionKey` (secret): optional, the SDK connection's key when it encrypts features.

```bash
blokctl connection add growthbook --name growthbook --field clientKey=sdk-abc123
```

## Use it

`examples/growthbook-checkout.json` is ejected as `workflows/v1/growthbook-checkout/growthbook-checkout.json`: `GET
/checkout/variant` answers whether the signed-in user gets the new checkout.

## Fake and tests

`fake/server.ts` is GrowthBook's SDK endpoint on `kit/fake-http.ts`: plain and encrypted feature payloads, and 400 for
an unknown key. The tests run the evaluator on hash, bucket, feature, condition and decryption vectors from GrowthBook's
SDK test suite (MIT), check that unsupported rules answer the default, and script 429, a 5xx or a dropped connection;
`timeout` is tested with a fetch that throws a `TimeoutError`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and client keys
```

## Example step

From `examples/growthbook-checkout.json`:

```json
{
  "name": "flag",
  "node": "growthbook/evaluate@1",
  "inputs": {
    "feature": "new-checkout",
    "attributes": { "id": "${auth.subject}", "country": "${request.headers.cf-ipcountry}" },
    "default": false
  },
  "connect": { "growthbook": "growthbook" }
}
```

## Changelog

- 0.1.0 (2026-12-21): first version, with `growthbook/evaluate@1` (Plane CLOUD-185).
