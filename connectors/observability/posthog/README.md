# posthog

Product analytics with PostHog: record events, identify people, and evaluate feature flags. `posthog/capture@1`
implements the `analytics/track@1` interface.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `posthog/capture@1` | `POST /i/v0/e/`: `{event, distinctId, properties?, timestamp?, groups?}` → `{accepted: true, uuid}` | `invalid_input`, `unauthorized`, `forbidden`, `rate_limited`, `upstream_unavailable`, `timeout` | `analytics.track` |
| `posthog/identify@1` | an `$identify` event: `{distinctId, set?, setOnce?, anonymousId?}` → `{accepted: true, uuid}` | the same | `analytics.identify` |
| `posthog/flag@1` | `POST /flags?v=2` for one flag: `{key, distinctId, groups?, personProperties?, groupProperties?}` → `{key, enabled, variant, payload?, reason?}` | `invalid_input`, `unauthorized`, `forbidden`, `quota_exceeded` (the flag quota is spent), `rate_limited`, `upstream_unavailable` | none |

Errors: 400 and 413 are `invalid_input`, 401 (a wrong project key) `unauthorized`, 403 `forbidden`, 429
`rate_limited`, a 5xx or no connection `upstream_unavailable`, each in PostHog's words; the key is never in a message.

### posthog/capture@1

```json
{
  "name": "track",
  "node": "posthog/capture@1",
  "inputs": { "event": "order_paid", "distinctId": "${auth.subject}", "properties": { "amount": "${order.amount}" } },
  "connect": { "posthog": "posthog" }
}
```

`groups` (`{"company": "acme"}`) adds the event to group analytics (`$groups`); `timestamp` (ISO 8601) backdates it.

### posthog/identify@1

```json
{
  "name": "identify",
  "node": "posthog/identify@1",
  "inputs": { "distinctId": "${login.userId}", "set": { "email": "${login.email}", "plan": "pro" }, "anonymousId": "${request.body.anonymousId}" },
  "connect": { "posthog": "posthog" }
}
```

`set` overwrites properties (`$set`), `setOnce` keeps the first value (`$set_once`), and `anonymousId` merges the
visitor's anonymous events into the person (`$anon_distinct_id`).

### posthog/flag@1

```json
{
  "name": "flag",
  "node": "posthog/flag@1",
  "inputs": { "key": "new-checkout", "distinctId": "${auth.subject}", "personProperties": { "plan": "pro" } },
  "connect": { "posthog": "posthog" }
}
```

A flag that is off, or that the project does not have, answers `enabled: false, variant: null`, not an error. A
multivariate flag answers its `variant`; a payload comes back as PostHog stores it (JSON text). `personProperties` and
`groupProperties` let PostHog evaluate a flag on properties it has not ingested yet. The flag endpoint's
`quotaLimited` answer is `quota_exceeded`; `errorsWhileComputingFlags` with the flag missing is `upstream_unavailable`.
A read changes nothing, so an answer lost in time is `upstream_unavailable` (retryable), not `timeout`.

## Connection

`posthog`, provider `posthog`:

- `apiKey`: the project API key (`phc_...`). It goes only in the request body and never appears in an error. A
  personal API key is not needed.
- `host` (optional): the instance, default `https://us.i.posthog.com`; `https://eu.i.posthog.com` for EU Cloud, or a
  self-hosted URL.
- `apiBase` (optional): overrides `host` (the fake in tests).

```bash
blokctl connection add posthog --name posthog --field apiKey=<project key> --field host=https://eu.i.posthog.com
```

## Sending twice

An event's `uuid` is `ctx.stepKey` turned into a UUID (v5 layout), and PostHog deduplicates events by uuid. A retried
step sends the same uuid and the event counts once, so `timeout` is retryable for capture and identify. Outside a run
(no `stepKey`) the uuid is random.

## Use it

`examples/checkout-flag.json` is ejected as `workflows/v1/checkout-flag/checkout-flag.json`: `POST /checkout/open` for
a signed-in user evaluates `new-checkout` and records `checkout_opened` with the flag's value.

## Fake and tests

`fake/server.ts` is PostHog's capture and flags endpoints on `kit/fake-http.ts`: a wrong key answers 401
`invalid_api_key`, an event without `event` or `distinct_id` 400, events are kept once per uuid; flags `new-checkout`
(on), `pricing-test` (variant `b` with a payload), `beta` (on for `plan: "pro"`) and `off-flag` (off). A test scripts
400, 403, 429, 5xx, `quotaLimited`, `errorsWhileComputingFlags` or a dropped connection.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and key, to bind as apiBase and apiKey
```

## Changelog

- 0.1.0: `posthog/capture@1`, `posthog/identify@1`, `posthog/flag@1`.
