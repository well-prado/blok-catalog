# sentry

Reports errors to Sentry through the envelope API, with the BLOK run's context. Implements the `error/capture@1`
interface.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `sentry/capture@1` | `POST /api/<project>/envelope/`: `{error: {type?, message, stack?}, level?, tags?, extra?, user?, environment?, release?, fingerprint?}` → `{accepted: true, id}` | `invalid_input` (an empty message, 400, 413), `unauthorized` (no or bad DSN, 401), `forbidden` (403: a disabled or other project), `quota_exceeded` (429 `usage_exceeded`), `rate_limited` (429), `upstream_unavailable` (5xx, no connection), `timeout` | `sentry.event` |

- The run's context goes with every event: `ctx.runId` as the tag `blok.run_id` (searchable), `ctx.stepKey` and
  `ctx.attempt` in extra (`blok.step_key`, `blok.attempt`).
- A V8 stack (Node.js, Bun) becomes Sentry frames, oldest first; any other stack goes in `extra.stack` as text.
- `level` is `fatal`, `error` (default), `warning`, `info` or `debug`; `fingerprint` sets how Sentry groups events.

```json
{
  "name": "report",
  "node": "sentry/capture@1",
  "inputs": {
    "error": { "type": "PaymentError", "message": "${request.body.message}" },
    "tags": { "route": "/checkout" },
    "extra": { "orderId": "${request.body.orderId}" }
  },
  "connect": { "sentry": "sentry" }
}
```

## Connection

`sentry`, provider `sentry`:

- `dsn`: the project's DSN, `https://<public key>@<host>/<project id>` (Settings > Client Keys). The endpoint is the
  DSN's host, a path before the project id kept (self-hosted Sentry under a path). The public key goes only in the
  `X-Sentry-Auth` header and never appears in an error.
- `apiBase` (optional): where envelopes go instead of the DSN's host: a Relay, or the fake in tests.

```bash
blokctl connection add sentry --name sentry --field dsn=https://<key>@o<org>.ingest.sentry.io/<project>
```

## Sending twice

The event's `event_id` is `ctx.stepKey` hashed (32 hex). A retried step sends the same id, and Sentry keeps the first
event with an id and drops the others, so `timeout` is retryable. Outside a run (no `stepKey`) the id is random.

## Use it

`examples/report-failure.json` is ejected as `workflows/v1/report-failure/report-failure.json`: `POST
/internal/report-failure` for a signed-in job reports the error it hands in, tagged with the job's name.

## Fake and tests

`fake/server.ts` is the envelope endpoint on `kit/fake-http.ts`: it checks `X-Sentry-Auth`'s key (a wrong one answers
401) and the project (another one answers 403), parses the envelope and keeps one event per `event_id`, answering
`{id}`. A test scripts 400, 413, 429, 5xx or a dropped connection, and a small server answers 429 with
`X-Sentry-Rate-Limits: ...:usage_exceeded`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and DSN, to bind as apiBase and dsn
```

## Changelog

- 0.1.0: `sentry/capture@1`.
