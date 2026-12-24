# schedules

Schedules people create while the app runs: each has its own cron, its own time zone and the data its fires carry. They
live in a table; every minute a sweep takes the ones that are due and queues one job per time. No node code:
`cron/next@1`, `cron/due@1`, `queue/enqueue@1`, `json/stringify@1`, `id/uuid@1`, `time/now@1` and `db/*`. A schedule
that is part of your app, the same for everyone, is a workflow with a `cron` trigger instead.

| Workflow | What it does |
|---|---|
| `POST /schedules` | `{name, cron, timezone?, missed?, data?}` for the signed-in user; 201 with `dueMs`, the next time. 422 says what is wrong with the cron or the time zone |
| `GET /schedules` | The user's schedules, with when each fires next, or `error` when it never will |
| `PUT /schedules/:id` | Changes it, pauses it (`active: false`) or resumes it. The next time counts from now |
| `DELETE /schedules/:id` | Deletes it; a fire already queued still runs |
| `GET /schedules/:id/fires` | The last 100 times it fired |
| cron `schedules/tick` | Every minute, queues a sweep |
| queue `schedules-sweep` | Up to 500 due schedules at a time, until none is due |
| queue `schedule-fired` | One time of one schedule: `{scheduleId, at, atMs, data}`. It records the time; **put what your app does here** |

Why a time never fires twice and is never skipped:

- **One transaction.** The sweep claims the due rows, moves each to its next time and queues its fires together. A server that
  dies in the middle leaves the rows as they were, still due; one that dies after leaves the jobs queued.
- **The next time counts from the last one, not from now**, so a late sweep fires what it missed. `missed: "latest"` fires
  only the latest of them, for a schedule where an old time means nothing.
- **The job id is the schedule and the time** (`schedule:<id>:<ms>`), and each job is a durable run.
- **A wrong schedule stops alone.** Its `error` says why, and the others fire.

When clocks change, a time the clock skips fires an hour later and a time it repeats fires once. Pass
`"clockChange": "wall"` to `cron/next@1` and `cron/due@1` to follow the wall's clock instead.

```bash
blokctl add recipe schedules
blokctl dev --workers
```

It needs BLOK 3.0.0-beta.28 or later. The smallest interval is the tick's, one minute; change `schedules/tick` for less. To
keep a user with many schedules from holding up the others, queue the fires with `"group"` set to the owner and
set `"fair": true` on the `schedule-fired` trigger.

Tested by `tests/schedules.test.ts`: 3,000 schedules with three or more times each, the server killed with `kill -9` eight
times while it fires them, every time of every schedule fired once. `SCHEDULES_DB=postgres://..` runs it on Postgres.
