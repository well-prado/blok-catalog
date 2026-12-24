# receipt-reader

Reads photos of receipts and invoices with AI: who, when, how much and what for. The amount is kept in cents, and a line
goes to a Google Sheet.

| Workflow | What it does |
|---|---|
| `POST /receipts` `{"contentBase64", "contentType"}` | Reads one picture and keeps it. 409 when the caller sent it before, 422 when no receipt can be read in it |
| `GET /receipts` | The caller's receipts, newest first, 200 at most |
| queue `receipt-reader` | Adds the receipt's line to the sheet |

```bash
blokctl add recipe receipt-reader     # also adds the openai and google-sheets connectors
blokctl connection add openai --name openai --field apiKey=<sk-...>
blokctl connection add google --name sheets --field accessToken=<OAuth token with the spreadsheets scope>
BLOK_PUBLIC_AI_MODEL=<a model that sees images> BLOK_PUBLIC_RECEIPTS_SHEET=<spreadsheet id> \
BLOK_PUBLIC_RECEIPTS_RANGE='Receipts!A:G' blokctl serve --workers
```

The sheet's columns are date, merchant, tax id, category, total, currency and who sent it. Google's access tokens last an
hour: refreshing the connection's token is the app's job (see the google-sheets connector's README).

The receipt and the job for its line are written in one transaction, so a receipt is never kept without its line being
due. While Google is busy the line waits and is tried again. Values go in as they are: a merchant named `=...` is never
run as a formula. The picture itself is not kept, only its hash.

A model can misread a total. Treat what it says as a first entry that someone checks, not as bookkeeping.

`blokctl check` warns that the route waits for the model inside the request: the person holding the phone wants to know
at once whether the picture was good.

Tested by `tests/receipt-reader.test.ts` against both connectors' fakes: a line in cents after a busy Google, the same
picture twice, one receipt list per person, a picture that is no receipt and a total that is no amount.
