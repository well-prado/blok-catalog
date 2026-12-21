# launchdarkly

Evaluate [LaunchDarkly](https://docs.launchdarkly.com/sdk/concepts/evaluation-reasons) feature flags server-side in a
workflow: kill switches, per-customer targeting and simple attribute rules, with no SDK in the app. The node polls the
environment's flags from the server-side SDK endpoint (`GET https://sdk.launchdarkly.com/sdk/latest-all`, as
LaunchDarkly's SDKs do in polling mode) and evaluates one flag for one context.

| Node | What it does | Effects |
|---|---|---|
| `launchdarkly/evaluate@1` | `{flag, context: {key, kind?, ...attributes}, default?}` → `{flag, value, variationIndex?, reason: {kind, ruleIndex?, ruleId?, prerequisiteKey?, errorKind?, detail?}}` | none |

## What is evaluated

In LaunchDarkly's order, for one single-kind context (`kind` defaults to `user`):

1. **Off**: a flag that is off serves its `offVariation` (reason `OFF`), or your `default` when it has none.
2. **Prerequisites**: each prerequisite flag must be on and serve the required variation, else the flag serves its off
   variation (reason `PREREQUISITE_FAILED`, `prerequisiteKey`). A cycle answers `ERROR` / `MALFORMED_FLAG`.
3. **Individual targets**: `targets` (user keys) and `contextTargets` (any kind), reason `TARGET_MATCH`.
4. **Rules**, in order: a rule matches when every clause does. A clause compares one attribute (`key`, a top-level
   attribute, or a `/path/reference`) with the **`in`** operator, honouring `negate` and `contextKind`; an array
   attribute matches when any element does; a missing attribute never matches. Reason `RULE_MATCH` with `ruleIndex` and
   `ruleId`.
5. **Fallthrough**: a fixed variation, reason `FALLTHROUGH`.

An unknown or deleted flag answers your `default` with `ERROR` / `FLAG_NOT_FOUND`; a variation index the flag does not
have answers it with `ERROR` / `MALFORMED_FLAG`.

**Not evaluated** (limits on purpose): percentage rollouts and experiments (a rule's or the fallthrough's `rollout`),
clause operators other than `in` (`startsWith`, `endsWith`, `matches`, `contains`, `lessThan`, `before`, `semVer*`,
`segmentMatch`, ...), segments, and multi-kind contexts. When the walk reaches one of these, the node does not guess: it
answers your `default` with `ERROR` / `UNSUPPORTED` and a `detail` saying what it met. A target or rule that matched
before it still decides. Keep flags that need those features on LaunchDarkly's own SDK.

The node sends no analytics or evaluation events to LaunchDarkly, so flag insights and experiment results do not see
these evaluations.

## Caching

The flags are kept 30 seconds per connection (in the worker's memory), so a change in LaunchDarkly reaches the app
within that time and many evaluations cost one request.

Errors (the catalog's common codes): `invalid_input` (a blank flag key, a context with no `key`), `unauthorized` (no
`sdkKey`, or LaunchDarkly refusing it: 401/403/404), `rate_limited` (429), `upstream_unavailable` (a 5xx, a dropped
connection), `timeout` (10 s). The node only reads, so the last three are retryable. Messages never carry the SDK key.

## Connection

`launchdarkly`, provider `launchdarkly`:

- `sdkKey` (secret): the environment's **server-side** SDK key (`sdk-...`; Project settings → Environments), sent as
  `Authorization` with no `Bearer`. Not the client-side id or the mobile key.
- `apiBase`: optional, default `https://sdk.launchdarkly.com`; a Relay Proxy's URL, or the fake in the tests.

```bash
blokctl connection add launchdarkly --name launchdarkly --field sdkKey=<sdk-...>
```

## Use it

`examples/launchdarkly-checkout.json` is ejected as `workflows/v1/launchdarkly-checkout/launchdarkly-checkout.json`:
`GET /checkout/flag` answers whether the signed-in user gets the new checkout, and why.

## Fake and tests

`fake/server.ts` is the SDK polling endpoint on `kit/fake-http.ts` with flags that exercise each step (off, targets,
context targets, `in` rules with `negate`, prerequisites) and each unsupported shape (a rollout, another operator). A
test scripts 429, a 5xx or a dropped connection; `timeout` is tested with a fetch that throws a `TimeoutError`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and SDK key
```

## Example step

From `examples/launchdarkly-checkout.json`:

```json
{
  "name": "flag",
  "node": "launchdarkly/evaluate@1",
  "inputs": {
    "flag": "new-checkout",
    "context": { "kind": "user", "key": "${auth.subject}", "country": "${request.headers.cf-ipcountry}" },
    "default": false
  },
  "connect": { "launchdarkly": "launchdarkly" }
}
```

## Changelog

- 0.1.0 (2026-12-21): first version, with `launchdarkly/evaluate@1` (Plane CLOUD-185).
