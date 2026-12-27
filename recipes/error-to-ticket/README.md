# error-to-ticket

Turns the app's errors into Plane work items without flooding the board: each kind of error opens one work item, and
every time it happens again the work item gets a comment with the count. No node code: the core's `crypto/hash@1`,
`db/*`, `render/template@1` and `queue/enqueue@1`, the plane connector and, optionally, the sentry connector.

| Workflow | What it does |
|---|---|
| `POST /errors` | `{id, service, type, message, stack?, route?, release?}` from a signed-in service: queues the occurrence and answers 202 at once; the same `id` sent twice is queued once; 422 without the required fields, 401 without a token |
| queue `error-ticket` | Fingerprints the error, counts it, opens the work item the first time (`plane/create-issue@1`), comments on it every other time (`plane/comment@1`); with `BLOK_PUBLIC_ERRORS_TO_SENTRY=on` also `sentry/capture@1` |
| runs that failed | `workflows/errors/failed-runs@1` hears of every run of the app that failed for good or got stuck (`runs` trigger) and hands it to the same steps: nothing to write in your workflows. Needs BLOK 3.0.0-beta.42 |
| `GET /errors` | The 50 kinds of error seen last: fingerprint, service, type, message, `count`, `issueId`, `issueSequence`, `firstSeen`, `lastSeen` |

How one kind of error gets one work item:

- The fingerprint is the SHA-256 (`crypto/hash@1`) of the service, the type and the message. `error_fingerprints`
  keeps one row per fingerprint: the job adds one to its `count` and reads the work item recorded for it.
- No work item yet: the job opens one with external id `error:<fingerprint>`. Two first reports handled at once
  both try, and Plane answers the second with the first (`status: "existing"`), so there is still one work item; the
  second job comments on it.
- A job is a durable run: a Plane or Sentry outage retries it with backoff, the steps it finished are not run again,
  and Plane's external id (the step key for comments) and Sentry's event id (from the step key) keep every retry at
  one work item, one comment, one event.

```bash
blokctl add recipe error-to-ticket      # also adds the plane and sentry connectors
blokctl connection add plane --name plane --field apiKey=<plane_api_...>
BLOK_PUBLIC_PLANE_WORKSPACE=acme BLOK_PUBLIC_PLANE_PROJECT_ID=<project uuid> blokctl dev --workers
curl -X POST localhost:3000/errors -H 'authorization: Bearer dev:billing' -H 'content-type: application/json' \
  -d '{"id":"req-1","service":"billing","type":"TypeError","message":"amount is undefined","route":"/checkout"}'
```

## Which failed runs

The kind of error of a run is its workflow, the error code and the step, so ids and amounts in the message open no new
work items; the message and the run id are in the description. Failures alike within a minute come as one report with
their count. A route's answer below 500 is an answer to its caller, not a failure, and a ticket that fails starts no
other. To hear of some workflows only, set `"workflows": ["billing/*"]` in the trigger of `failed-runs.json`; to hear of
a missed `deadline` too, add `"deadline_missed"` to its `on`.

## From a workflow's onError

For an error that BLOK does not count as a failed run (one your route answers with a 4xx), or for a kind of your own.

Any step can hand its failure to the same job: `onError` runs once the failure is final (not while a durable run will
still retry it), and the step still fails as before. With no `id`, `queue/enqueue@1` keys the job by the step, so a
replay queues it once.

```json
{
  "name": "charge",
  "node": "asaas/create-charge@1",
  "inputs": { "customer": "${request.body.customer}", "billingType": "PIX", "value": 49.9, "dueDate": "2027-01-10" },
  "connect": { "asaas": "asaas" },
  "onError": [
    {
      "name": "report",
      "node": "queue/enqueue@1",
      "inputs": {
        "queue": "error-ticket",
        "payload": { "service": "billing", "type": "${error.code}", "message": "${error.message}", "route": "/charges" }
      }
    }
  ]
}
```

## Things to change

- **What counts as the same error.** The fingerprint is `service`, `type` and `message`. A message that carries ids
  or amounts makes every occurrence new: send a stable `message` (the error's template) or change the `fp` step's
  `value` (to the route and the first stack frame, say).
- **Another tracker.** The ticket steps are one node each: `linear/create-issue@1`, `jira/create-issue@1`,
  `github/create-issue@1` (with `github/add-comment@1`) or, for a support desk, `zendesk/create-ticket@1` fit in place
  of `plane/create-issue@1` (`blokctl add connector <name>`, then change `node`, `inputs` and `connect`); keep the
  fingerprint and the count as they are. A tracker without a comment node can skip the `again` branch and only count.
- **Sentry.** The sentry connector comes with the recipe; it runs only with `BLOK_PUBLIC_ERRORS_TO_SENTRY=on` and a
  `sentry` connection (`--field dsn=<DSN>`). Its events are grouped by the same fingerprint.
- **Who may report.** `POST /errors` takes any signed-in subject; give your services their own tokens, or check
  `${auth.subject}` against a list.

The title is `[service] type: message`, cut at 250 characters; the description is `templates/error-ticket.txt`
(route, release, fingerprint, stack).

Tested by `tests/error-to-ticket.test.ts` against the plane and sentry fakes: the first occurrence opens one work item
and one Sentry event, the same error again comments with the count, a resent occurrence counts once, another message
opens another work item, two first reports at once make one work item, a Plane outage is retried into one work item,
a workflow's `onError` reports through the same job, a run that fails for good
opens its work item by itself, and an anonymous report is refused.
