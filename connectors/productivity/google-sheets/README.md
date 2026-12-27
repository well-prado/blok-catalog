# google-sheets

Reads, finds, appends, updates, upserts and deletes rows in Google Sheets, and makes spreadsheets and tabs, through the Sheets API v4, over
plain `fetch` (no googleapis package).

| Node | What it does | Effects |
|---|---|---|
| `google-sheets/read-rows@1` | `values.get`: `{spreadsheetId, range, headers?}` → `{range, rows, records?}`. `rows` are the formatted strings Sheets gives (trailing empty cells dropped); `headers: true` adds `records`, one object per row after the first, keyed by the first row | none |
| `google-sheets/append-rows@1` | `values.append` after the table in `range`: `{spreadsheetId, range, rows, valueInputOption?}` → `{status: "appended", spreadsheetId, updatedRange, updatedRows, updatedCells}` | `sheets.append` |
| `google-sheets/update-range@1` | `values.update` from the top-left cell of `range`: `{spreadsheetId, range, rows, valueInputOption?}` → `{spreadsheetId, updatedRange, updatedRows, updatedColumns, updatedCells}` | `sheets.update` |
| `google-sheets/find-rows@1` | Finds the rows of a tab whose columns hold the given values. Row 1 names the columns; no values gives every row. `{spreadsheetId, sheet, where?, limit?}` → `{rows, found}` | none |
| `google-sheets/upsert-row@1` | Updates the row whose key column holds the value given, or adds one. Row 1 names the columns; columns not given keep what they have. `{spreadsheetId, sheet, key, values}` → `{status, row}` | `sheets.update` |
| `google-sheets/clear-range@1` | Empties a range's values; formats stay. `{spreadsheetId, range}` → `{clearedRange}` | `sheets.update` |
| `google-sheets/list-tabs@1` | Lists a spreadsheet's tabs and their size. `{spreadsheetId}` → `{title, url, tabs}` | none |
| `google-sheets/create-spreadsheet@1` | Creates a spreadsheet, with one tab per name given and its header row. `{title, tabs?}` → `{status, id?, url?}` | `sheets.create` |
| `google-sheets/delete-rows@1` | Deletes rows of a tab; those below move up. `{spreadsheetId, sheet, firstRow, count?}` → `{status}` | `google-sheets.write` |
| `google-sheets/add-tab@1` | Adds a tab, with a header row when given. A name already there is conflict. `{spreadsheetId, sheet, columns?}` → `{sheetId}` | `google-sheets.write` |
| `google-sheets/delete-tab@1` | Deletes a tab with all it holds. `{spreadsheetId, sheet}` → `{deleted}` | `google-sheets.delete` |
| `google-sheets/copy-tab@1` | Copies a tab inside the same spreadsheet, for example a month's template. `{spreadsheetId, sheet, newName}` → `{status, sheetId?}` | `google-sheets.write` |
| `google-sheets/list-new-rows@1` | Lists the rows added below the last one seen, by the names in row 1, for a workflow that runs on a schedule. `{spreadsheetId, sheet, lastRow?}` → `{rows, lastRow}` | none |
| `google-sheets/listen@1` | Runs a workflow for each row added below the last one of a Google Sheets tab. The `source` of a `stream` trigger. | `stream.source` |

`valueInputOption` defaults to `RAW`: values are stored as given. `USER_ENTERED` parses them as if typed, so a cell
that starts with `=` becomes a formula; never use it with text a user sent.

Errors, the same on every node, each in Google's words and never with the token:

The errors are the catalog's common codes (STANDARD.md), the message in Google's words:

- `invalid_input`: 400 or 422: a range Sheets cannot parse (an unknown tab), values beyond an update's range.
- `unauthorized`: 401, the token expired or was revoked. Refresh it and retry.
- `forbidden`: 403, a token without the spreadsheets scope.
- `not_found`: 404, no spreadsheet with that id (or not shared with the token's account).
- `conflict`: 409 or 412. `provider_rejected`: any other 4xx.
- `rate_limited`: 429, a per-minute quota.
- `upstream_unavailable`: no answer, a dropped connection, a 5xx. After an append it says the rows may have been
  appended.

## Connection

`sheets`, provider `google`:

- `accessToken`: a Google OAuth 2.0 access token with the `https://www.googleapis.com/auth/spreadsheets` scope
  (`spreadsheets.readonly` is enough for `read-rows`). Sent only as the `Authorization: Bearer` header.
- `apiBase` (optional): the fake, or a proxy. Default `https://sheets.googleapis.com`.

BLOK gets and renews the token of a connected account ([Signing in](#signing-in)), of a person or, with `--grant
jwt_bearer`, of a service account. Bound by hand, a token lives about an hour.

```bash
blokctl connection add google --name google --field accessToken=<access token>
```

## Appending twice

Sheets takes no idempotency key and has no way to tell whether an append landed. So `append-rows` appends only when
`ctx.stepStarts` is 1. A step that has started before (a crash or a timeout after it began) appends nothing and
answers `{"status": "maybe_appended", "spreadsheetId"}`: the workflow decides whether to read the sheet and append
again. `update-range` writes the same values to the same cells, so it simply runs again.

## Steps

```json
{ "name": "rows", "node": "google-sheets/read-rows@1", "inputs": { "spreadsheetId": "<spreadsheet id>", "range": "Leads!A1:D100", "headers": true }, "connect": { "sheets": "sheets" } }
```

```json
{ "name": "log", "node": "google-sheets/append-rows@1", "inputs": { "spreadsheetId": "<spreadsheet id>", "range": "Leads", "rows": [["${request.body.name}", "${request.body.email}"]], "valueInputOption": "RAW" }, "connect": { "sheets": "sheets" } }
```

```json
{ "name": "total", "node": "google-sheets/update-range@1", "inputs": { "spreadsheetId": "<spreadsheet id>", "range": "Summary!B2", "rows": [["=SUM(Leads!C:C)"]], "valueInputOption": "USER_ENTERED" }, "connect": { "sheets": "sheets" } }
```

## Use it

`examples/sheets-append.json` is ejected as `workflows/v1/sheets-append/sheets-append.json`: `POST /sheets/rows` for
a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is `values.get`, `values.append` and `values.update` on `kit/fake-http.ts`, over one spreadsheet
(`SHEET_ID`, tab `Sheet1`): a wrong token answers 401, `NO_SCOPE_TOKEN` 403, an unknown spreadsheet 404, an unknown
tab 400 `Unable to parse range`; a test scripts 429, 5xx or a dropped connection. Ranges must name their tab.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and token, to bind as apiBase and accessToken
```

## More steps

`find-rows` and `upsert-row` read a tab as a table: row 1 names the columns. `upsert-row` looks for the row first, so a repeated
step finds the one it wrote. Two runs at the same moment can still add the same key twice: Sheets has no lock.

```json
{ "name": "findRows", "node": "google-sheets/find-rows@1", "inputs": { "spreadsheetId": "s1", "sheet": "Leads", "where": { "plan": "pro" } }, "connect": { "sheets": "sheets" } }
```

```json
{ "name": "upsertRow", "node": "google-sheets/upsert-row@1", "inputs": { "spreadsheetId": "s1", "sheet": "Leads", "key": "email", "values": { "email": "bob@example.com", "plan": "pro" } }, "connect": { "sheets": "sheets" } }
```

```json
{ "name": "clearRange", "node": "google-sheets/clear-range@1", "inputs": { "spreadsheetId": "s1", "range": "Leads!A2:Z" }, "connect": { "sheets": "sheets" } }
```

```json
{ "name": "listTabs", "node": "google-sheets/list-tabs@1", "inputs": { "spreadsheetId": "s1" }, "connect": { "sheets": "sheets" } }
```

```json
{ "name": "createSpreadsheet", "node": "google-sheets/create-spreadsheet@1", "inputs": { "title": "CRM", "tabs": [ { "title": "Leads", "columns": [ "email" ] } ] }, "connect": { "sheets": "sheets" } }
```

## More steps

`list-new-rows` is how a cron workflow watches a sheet that only grows (a form's answers): keep `lastRow` and give it back.

```json
{ "name": "deleteRows", "node": "google-sheets/delete-rows@1", "inputs": { "spreadsheetId": "s1", "sheet": "Old", "firstRow": 3, "count": 2 }, "connect": { "sheets": "sheets" } }
```

```json
{ "name": "addTab", "node": "google-sheets/add-tab@1", "inputs": { "spreadsheetId": "s1", "sheet": "2027", "columns": [ "Name" ] }, "connect": { "sheets": "sheets" } }
```

```json
{ "name": "deleteTab", "node": "google-sheets/delete-tab@1", "inputs": { "spreadsheetId": "s1", "sheet": "Old" }, "connect": { "sheets": "sheets" } }
```

```json
{ "name": "copyTab", "node": "google-sheets/copy-tab@1", "inputs": { "spreadsheetId": "s1", "sheet": "Leads", "newName": "Jan" }, "connect": { "sheets": "sheets" } }
```

```json
{ "name": "listNewRows", "node": "google-sheets/list-new-rows@1", "inputs": { "spreadsheetId": "s1", "sheet": "Leads", "lastRow": 2 }, "connect": { "sheets": "sheets" } }
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add google --name google-app --field clientId=... --field clientSecret=...
blokctl connection connect sheets --connector google-sheets
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Turn on this API in the Google Cloud project of the client. While the project's consent
screen is in Testing, Google ends the sign-in after seven days: publish it, or keep it Internal to your Workspace.

## A workflow for each new item

Each look says when the next one is (`nextAt`), and from BLOK 3.0.0-beta.43 the app may sleep until then. An older BLOK keeps it running.
When the service says it was asked too often, the next look waits as long as it asked. A changed input starts from now again.

### `google-sheets/listen@1`

Runs a workflow for each row added below the last one of a Google Sheets tab. It is the `source` of a `stream` trigger, run with `serve --workers` or `dev --workers`:

```json
{"trigger": {"stream": {"name": "new-leads", "group": "app", "maxAttempts": 10, "source": {"node": "google-sheets/listen@1", "inputs": {"spreadsheetId": "abc", "sheet": "Leads"}, "connect": {"sheets": "sheets"}}}}}
```

`${request.body}` is {row, values}, values by the column names in row 1. The first time it starts from now, and a crash loses and repeats none. Needs BLOK 3.0.0-beta.27. Rows go in as they are at the look: a person who fills a row cell by cell may be read halfway. Rows put in between others are not new. When rows are deleted, it goes on after the last row it saw, found by its content.

## Changelog

- 0.6.0: a source says when it looks next (`nextAt`), so that an app on BLOK 3.0.0-beta.43 may sleep until then (Plane CAT-115).
- 0.5.0: `google-sheets/listen@1`: a workflow for each new item (Plane CAT-100). `google-sheets/list-new-rows@1` no longer fails when the last row is the last one the tab has room for.
- 0.4.1: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.4.0: `google-sheets/delete-rows@1`, `google-sheets/add-tab@1`, `google-sheets/delete-tab@1`, `google-sheets/copy-tab@1` and `google-sheets/list-new-rows@1`.
- 0.3.0: `google-sheets/find-rows@1`, `google-sheets/upsert-row@1`, `google-sheets/clear-range@1`, `google-sheets/list-tabs@1`, `google-sheets/create-spreadsheet@1`.
- 0.2.0: catalog standard v1. Common error codes: `google_sheets_refused` is now `invalid_input`, `forbidden`,
  `conflict` or `provider_rejected` by HTTP status; `google_sheets_unauthorized`, `google_sheets_not_found`,
  `google_sheets_rate_limited` and `google_sheets_unreachable` are `unauthorized`, `not_found`, `rate_limited` and
  `upstream_unavailable`. A `<node>.test.json` beside each contract.
- 0.1.0: first release.
