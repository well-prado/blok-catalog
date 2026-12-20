# csv-report

A CSV export of the signed-in user's rows that never makes them wait: the request is answered at once, a queue job
builds the file and stores it in a bucket, and the report's status answers a download link that expires. No node
code: the core's `id/uuid@1`, `db/*`, `queue/enqueue@1` and `csv/write@1`, and the s3 connector (`s3/put-object@1`,
`s3/presign@1`).

| Workflow | What it does |
|---|---|
| `POST /reports` | Keeps a `queued` report for the caller and queues its build in one transaction; 202 `{id, status: "queued"}` |
| queue `csv-report` | Marks it `running`, reads the owner's rows (`queries/reports/rows.sql`), writes them with `csv/write@1` and stores the file at `reports/<owner>/<id>.csv` with `s3/put-object@1`, then marks it `ready` with its `rowCount` |
| `GET /reports/:id` | `{id, status, rowCount, createdAt, readyAt}` (`queued`, `running`, `ready`, `failed`) and, once it is `ready`, `downloadUrl`, a presigned GET that works for 10 minutes, with `downloadExpiresAt`; ask again for a fresh link |

Every route needs a signed-in user, and a report is found only by its owner (another user's id is a 404). The file's
key is made from the owner and the report id, never from the request.

How it behaves:

- The CSV starts with a UTF-8 BOM, so Excel reads accents right, and `escapeFormulas` prefixes `'` to a cell that
  starts with `=`, `+`, `-` or `@`, so a value a user typed is never run as a formula (CSV injection). Commas,
  quotes and line breaks are quoted.
- The build is a durable job: a bucket outage (5xx, `SlowDown`) retries it, and writing the same bytes to the same
  key again leaves one file. A failure that will not pass (more than 10,000 rows, which `csv/write@1` refuses as
  `too_large`; a bucket that refuses the write) fails the job for good, and the `running` step's `undo` marks the
  report `failed`.
- The link is S3's own presigned URL, so the file goes from the bucket to the browser without passing through the
  app, and stops working by itself.

```bash
blokctl add recipe csv-report           # also adds the s3 connector
blokctl connection add s3 --name s3 --field accessKeyId=<id> --field secretAccessKey=<secret> --field bucket=<bucket> --field region=<region>
blokctl dev --workers
```

Things to change:

- **What is exported.** `migrations/reports.sql` makes an example table, `entries`, and
  `queries/reports/rows.sql` reads it. Point the query at your table (keep `WHERE owner_id = :owner` and the
  `LIMIT 10001`), name its columns as you want them in the file, and list them in the `csv` step's `columns`. Drop
  `entries` from the migration if you do not need it.
- **Filters.** Add a `"body"` schema to `POST /reports` (`{from, to}`), keep the values in `reports` and pass them
  to the rows query from the job.
- **Separator and line ends.** `"separator": ";"` on the `csv` step for spreadsheets set to a comma decimal
  separator (Excel in Portuguese), `"lineEnding": "lf"` for Unix tools.
- **Another store.** `s3/put-object@1` and `s3/presign@1` implement `storage/put@1` and `storage/presign@1`, as the
  nodes of `azure-blob` and `gcs` do: add that connector and change the two steps' `node` and `connect`.
- **More than 10,000 rows.** `csv/write@1` holds the whole file in memory and stops there; for larger exports, split
  the job in pages (`data/cursor@1`) and write one file per page.
- **Old files.** A cron workflow can delete reports older than a week with `db/write@1` and their files with
  `s3/delete-object@1`, or set a lifecycle rule on the `reports/` prefix of the bucket.

Why a presigned link and not `url/sign@1`: `url/sign@1` signs a link to a route of the app, which would then have to
read the file from the bucket and send it on; a presigned link sends the browser to the bucket itself, with the same
expiry, and the app never touches the file again. Use `url/sign@1` (and `url/verify@1` on a route) when the file
lives where the browser cannot reach it.

Tested by `tests/csv-report.test.ts` against the s3 connector's fake: the CSV of the user's rows (order, quoting,
an escaped formula, the BOM in the bytes sent, no row of another user) and an expiring link, an empty export (the
header alone), polling before it is ready, another user's report (404) and no user (401), a bucket outage retried
until it is ready, and a bucket that refuses the write marking the report failed.
