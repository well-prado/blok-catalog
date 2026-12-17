# google-sheets

Reads, appends and updates rows in Google Sheets through the Sheets API v4, over plain `fetch` (no googleapis package).

| Node | What it does | Effects |
|---|---|---|
| `google-sheets/read-rows@1` | `values.get`: `{spreadsheetId, range, headers?}` → `{range, rows, records?}`. `rows` are the formatted strings Sheets gives (trailing empty cells dropped); `headers: true` adds `records`, one object per row after the first, keyed by the first row | none |
| `google-sheets/append-rows@1` | `values.append` after the table in `range`: `{spreadsheetId, range, rows, valueInputOption?}` → `{status: "appended", spreadsheetId, updatedRange, updatedRows, updatedCells}` | `sheets.append` |
| `google-sheets/update-range@1` | `values.update` from the top-left cell of `range`: `{spreadsheetId, range, rows, valueInputOption?}` → `{spreadsheetId, updatedRange, updatedRows, updatedColumns, updatedCells}` | `sheets.update` |

`valueInputOption` defaults to `RAW`: values are stored as given. `USER_ENTERED` parses them as if typed, so a cell
that starts with `=` becomes a formula; never use it with text a user sent.

Errors, the same on every node, each in Google's words and never with the token:

- `google_sheets_unauthorized`: 401, the token expired or was revoked. Refresh it and retry.
- `google_sheets_refused`: another 4xx: a range Sheets cannot parse (an unknown tab), a token without the
  spreadsheets scope (403), values beyond an update's range.
- `google_sheets_not_found`: 404, no spreadsheet with that id (or not shared with the token's account).
- `google_sheets_rate_limited`: 429, a per-minute quota.
- `google_sheets_unreachable`: no answer, a dropped connection, a 5xx. After an append it says the rows may have
  been appended.

## Connection

`sheets`, provider `google`:

- `accessToken`: a Google OAuth 2.0 access token with the `https://www.googleapis.com/auth/spreadsheets` scope
  (`spreadsheets.readonly` is enough for `read-rows`). Sent only as the `Authorization: Bearer` header.
- `apiBase` (optional): the fake, or a proxy. Default `https://sheets.googleapis.com`.

Getting and refreshing the token (a service account's signed JWT, or a user's consent and refresh token) is out of
scope for v0.1: the app does it and binds the current token. An access token lives about an hour, so an app that
holds one for longer refreshes it on `google_sheets_unauthorized`.

```bash
blokctl connection add google --name google --field accessToken=<access token>
```

## Appending twice

Sheets takes no idempotency key and has no way to tell whether an append landed. So `append-rows` appends only when
`ctx.stepStarts` is 1. A step that has started before (a crash or a timeout after it began) appends nothing and
answers `{"status": "maybe_appended", "spreadsheetId"}`: the workflow decides whether to read the sheet and append
again. `update-range` writes the same values to the same cells, so it simply runs again.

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
