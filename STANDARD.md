# Catalog node standard v1

Every node in this catalog (a connector's or a single one) follows these rules. `bun run gate` checks them
(`scripts/checks.ts`, rule `standard`), so a node that breaks one does not merge. The BLOK core will carry the same
rules as ADR 0033 (Plane BLOK-72) and the interfaces as `"implements"` checks (BLOK-73); until then this file and
`interfaces/` are the source.

## Ids

- A connector node: `<connector>/<verb-object>@<major>` (`resend/send-email@1`, `asaas/create-charge@1`).
- A single node: `<family>/<verb-object>@<major>` (`text/slugify@1`, `pdf/merge@1`).
- A breaking change is a new major (`@2`) beside the old one; `@1` keeps working.

## Errors

A node declares in `"errors"` only codes from this table, plus codes prefixed with its connector's name
(`asaas_`, `google_drive_`: the name with `-` turned into `_`) for something no common code says. A prefixed code
never repeats a common meaning (`x_refused`, `x_unreachable`, `x_rate_limited`, `x_unauthorized`, `x_not_found`,
`x_overloaded` are refused: use the common code).

| code | retryable | meaning |
| --- | --- | --- |
| `invalid_input` | no | the input passed the schema, but the service refused a field or format (HTTP 400, 422) |
| `unauthorized` | no | the connection's credential is missing, wrong or expired (401) |
| `forbidden` | no | the credential is valid but may not do this (403) |
| `not_found` | no | the thing asked for does not exist (404) |
| `conflict` | no | it exists already, a stale version, or its state does not allow it (409) |
| `provider_rejected` | no | the service refused by its own business rule (card declined, number blocked) |
| `quota_exceeded` | no | the account's plan limit is spent (it does not come back by itself) |
| `rate_limited` | **yes** | 429: try again after Retry-After |
| `upstream_unavailable` | **yes** | 5xx, 529, connection refused, DNS: nothing was done |
| `timeout` | only with an idempotency key | no answer in time: the effect may have happened |
| `invalid_signature` | no | a webhook's signature does not match (`verify-webhook` nodes) |

- `rate_limited` and `upstream_unavailable`, when declared, are always in `"retryable"`.
- `timeout` goes in `"retryable"` only when the node sends `ctx.stepKey` as the service's idempotency key, so a retry
  cannot act twice. A node that cannot send one answers a status (`maybe_sent`) or `timeout`, never retries blindly.
- The error message is the service's own words when it gives some, and never carries a secret (a token in a URL).

## Connections

- Secrets only from `ctx.connections.<handle>.<field>`; never `process.env`.
- A node that calls an HTTP service takes an optional `apiBase` field on its connection (default: the service's real
  base URL), so tests point it at the fake and a self-hosted or regional endpoint works.

## Effects and idempotency

- `"effects"` lists what the node changes outside its output (`email.send`, `payment.charge`); `[]` for a read.
- A node that moves money or sends a message sends `ctx.stepKey` as the idempotency key when the service takes one;
  when it does not, it acts only on `ctx.stepStarts == 1` and answers `maybe_sent` (or the like) otherwise.
- Such a node lists `"nothingDone": ["rate_limited"]`: BLOK then does not count a start the service refused with that
  error, so the retry sends (BLOK newer than beta.25; an older one ignores the field). Only for an error that, on every
  path that raises it, means nothing was done: never `upstream_unavailable` or `timeout`, and not when an earlier call of
  the same node already acted. Such a node throws another code there, or is listed with its reason in `NOT_NOTHING_DONE`
  (`scripts/checks.ts`).
- A node over a connection it opens itself (a database, a broker) knows when nothing left: the connection never opened,
  or its transaction never committed. It raises a retryable code of its own there, `<connector>_not_sent` or
  `<connector>_not_applied`, listed in `"nothingDone"`, and keeps `upstream_unavailable` for a lost answer.
- A node that listens to a broker, the `source` of a `stream` trigger (BLOK newer than beta.26), is `<connector>/listen@1`
  with the one effect `stream.source`. It acknowledges a message only after `await ctx.deliver(..)` returned, gives each
  message an `id` that comes from the broker when it has one, stops on a delivery that fails, and returns by itself after
  5 minutes. Its tests show a message that was not stored coming again.
- A `rate_limited` error says how long the service asked to wait, when it tells: `(retry after N s)` in the message for
  people, and the same wait as the error's `retryAfterMs` for BLOK, which then tries again only after it (BLOK newer
  than beta.25; an older one ignores the field and retries on its own backoff). The node's `fail` sets it; the gate is
  red for a file that writes the wait only in the message.

## Binary data

A file in an input or output is `{ "storageKey" }` (read and written by the `storage/*` interfaces) or
`contentBase64` with a `maxLength` (5 MB of data at most). Never a path on disk.

## Schemas

Contracts use only the JSON Schema keywords the BLOK host checks (`type`, `properties`, `required`,
`additionalProperties`, `items`, `enum`, `oneOf`/`anyOf`/`allOf`, lengths, ranges, `pattern`, `format`). A `const` is
written `"enum": [value]`; `const`, `if`/`then`/`else`, `patternProperties`, `dependent*`, `$defs` and
`unevaluatedProperties` are refused by the gate, since the host would accept anything there.

## Interfaces

A provider node that does what a family does says so: `"implements": "email/send@1"`. The interface lives in
`interfaces/<family>/<verb>@<major>.json` (`input`, `output`, the errors callers should expect). The gate checks:

- every field the interface requires on input is one the node accepts;
- every field the node requires on input is one the interface has (a caller of the interface can supply it);
- every field the interface requires on output is required in the node's output.

The node may take more optional fields and answer more fields than the interface. A new family is a new file in
`interfaces/`: one file each, so two pull requests never touch the same file.

## Tests

- Every contract has `<node>.test.json` beside it (the format `blokctl test` runs: `{ node, connections?, cases[{ name,
  input, connections?, expect: { output | error } }] }`). Its cases need no network: validation, signatures, pure
  results, and the outage path (`apiBase` on a closed port such as `http://127.0.0.1:9` → `upstream_unavailable`).
  `bun test` runs them in `scripts/node-cases.test.ts`; `blokctl test` runs them in an app.
- A connector also keeps `fake/` and `tests/*.test.ts` (bun) for every behaviour against a fake of the service: each
  declared error, the idempotency key, the maybe-sent path.

## README and CHANGELOG

A connector's `README.md` names each node id with an example step (a fenced `json` block) and its connection fields.
A single node's pack also keeps `CHANGELOG.md`; a connector records changes in its `connector.json` `version` and the
README's `## Changelog`.
