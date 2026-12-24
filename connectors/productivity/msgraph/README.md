# msgraph

Outlook email and calendar (Teams meetings too), OneDrive and SharePoint files, Excel rows and SharePoint lists through
Microsoft Graph v1.0, over plain `fetch` (no Graph SDK).

| Node | What it does | Effects |
|---|---|---|
| `msgraph/create-event@1` | `POST /v1.0/users/{user}/events` (or `/me/events`): `{user?, subject, body?, bodyType?: "html" \| "text", start: {dateTime, timeZone}, end, location?, attendees?: [{email, name?, type?}], onlineMeeting?, timeZone?}` → `{status: "created", eventId, iCalUId, webLink, start, end, onlineMeetingUrl?}` | `msgraph.write` |
| `msgraph/send-mail@1` | implements `email/send@1`. `POST /v1.0/users/{from}/sendMail` (202, no body): `{from, to: [..], cc?, bcc?, subject, html?, text?, replyTo?, attachments?: [{filename, contentBase64, contentType?}], tags?, saveToSentItems?}` → `{id, provider: "msgraph", status: "sent" \| "maybe_sent"}` | `msgraph.send` |
| `msgraph/list-messages@1` | Lists a mailbox folder's messages, newest first, a page at a time. `{user?, folder?, search?, unreadOnly?, limit?, cursor?}` → `{messages, cursor}` | none |
| `msgraph/get-message@1` | Reads a message with its body and, up to 5 MB in all, its attached files. `{user?, messageId, asText?, withFiles?}` → `{id, subject, from, to, cc, receivedAt, body, bodyType, attachments}` | none |
| `msgraph/list-files@1` | Lists a folder's files and folders in OneDrive or SharePoint, a page at a time. `{user?, siteId?, driveId?, folder?, limit?, cursor?}` → `{files, cursor}` | none |
| `msgraph/download-file@1` | Downloads a file of up to 5 MB from OneDrive or SharePoint. `{user?, siteId?, driveId?, path}` → `{filename, contentType, size, contentBase64}` | none |
| `msgraph/upload-file@1` | Uploads a file of up to 5 MB to OneDrive or SharePoint, over the one at that path if there is one. `{user?, siteId?, driveId?, path, contentBase64, contentType?}` → `{id, name, size, url}` | `msgraph.files` |
| `msgraph/read-sheet@1` | Reads the cells of an Excel worksheet in OneDrive or SharePoint; with headers, each row by column name too. `{user?, siteId?, driveId?, path, sheet, range?, headers?}` → `{address, rows, records?}` | none |
| `msgraph/append-table-rows@1` | Adds rows at the end of a table in an Excel file. `{user?, siteId?, driveId?, path, table, rows}` → `{status, added?}` | `msgraph.files` |
| `msgraph/list-items@1` | Lists a SharePoint list's items with their columns, a page at a time. `{siteId, listId, filter?, limit?, cursor?}` → `{items, cursor}` | none |
| `msgraph/create-list-item@1` | Adds an item to a SharePoint list. `{siteId, listId, fields}` → `{status, id?, url?}` | `msgraph.write` |

Addresses are `x@y.com` or `"Name <x@y.com>"`. `tags` become the message's Outlook categories. `timeZone` on
create-event is sent as `Prefer: outlook.timezone="<zone>"`, the zone of the answer's `start` and `end` (default UTC).

Errors, in Graph's words with Graph's error code, never with a token or the client secret (the catalog's common codes):

- `invalid_input`: refused before calling (send-mail without `html` or `text`, an address that is not one, attachments
  over 4,000,000 base64 characters together; create-event without `user` on client credentials, since an app token
  has no `/me`; a `timeZone` with a quote), or Graph's 400.
- `unauthorized`: Graph's 401 (a token expired, revoked or for another resource), or the token endpoint refused the
  client credentials (`invalid_client`: a wrong secret; an unknown tenant).
- `forbidden`: 403 `ErrorAccessDenied`: the app or user lacks `Calendars.ReadWrite` / `Mail.Send`, or an
  application access policy keeps the app out of that mailbox.
- `not_found`: 404, e.g. `ErrorInvalidUser`: no such mailbox.
- `conflict` (create-event): 409.
- `quota_exceeded`: `ErrorQuotaExceeded` (mailbox full), `ErrorExceededMessageLimit` / `ErrorSubmissionQuotaExceeded`
  (sending limits).
- `rate_limited`: 429 (Graph throttling); the message carries `Retry-After`.
- `upstream_unavailable`: a 5xx, a dropped connection, nothing listening (then "nothing was sent").
- `timeout`: no answer in 15 s. Retryable on create-event (transactionId), not on send-mail.

## Connection

`msgraph`, provider `microsoft`. Either:

- `accessToken`: a Graph token the app already has. A delegated one (a signed-in user) can use `/me`, so `user` may
  be left out; or
- `tenantId`, `clientId`, `clientSecret`: the node mints an app-only token itself with the client credentials grant
  (`POST {authBase}/{tenantId}/oauth2/v2.0/token`, `scope=https://graph.microsoft.com/.default`) and keeps it in the
  worker's memory until a minute before it expires (keyed by tenant, client, a hash of the secret and authBase; a 401
  from Graph drops it). The app registration needs the application permissions `Calendars.ReadWrite` and `Mail.Send`
  with admin consent; consider an application access policy to limit it to the mailboxes it should use.

Plus `apiBase` (default `https://graph.microsoft.com`) and `authBase` (default `https://login.microsoftonline.com`),
optional, for the fake or a national cloud.

```bash
blokctl connection add microsoft --name microsoft --field tenantId=<tenant> --field clientId=<app id> --field clientSecret=<secret>
# or, with a token the app obtained:
blokctl connection add microsoft --name microsoft --field accessToken=<token>
```

## Creating and sending twice

- `create-event` sends `ctx.stepKey` as the event's `transactionId`, the field Graph documents for "avoiding
  redundant POST operations in case of client retries to create the same event". A step retried or replayed after a
  crash or a timeout sends the same `transactionId` and gets the first event back. Outside a run it is a random UUID.
- `send-mail`: Graph's `sendMail` takes no idempotency key and answers 202 with no body, so there is no message id to
  return and no way to ask whether a send happened. The node therefore makes its own `id`: `ctx.stepKey` (stable for
  the step, so a replay answers the same `id`), or a random UUID outside a run. It travels in the message as the
  `X-Blok-Message-Id` header, so the message can be found in Sent Items. The node sends only when `ctx.stepStarts` is
  1; a step that has started before sends nothing and answers `{id, provider: "msgraph", status: "maybe_sent"}`. The
  output adds `status` to `email/send@1`'s `{id, provider}`.

## Shared code

The nodes share `nodes/v1/msgraph/lib/client.ts` (the HTTP call, its timeout and the error mapping), a module with
`module.json` id `msgraph/lib@1` that each contract lists in `"uses": {"modules": [..]}`, so `blokctl check` sees
no import leaving a node's folder and `blokctl node add` brings the module along.

## Use it

`examples/outlook-invite.json` is ejected as `workflows/v1/outlook-invite/outlook-invite.json`: `POST /outlook/invite`
for a signed-in caller books a Teams meeting in the organizer's calendar and emails the guest the join link; rate
limited, every error code given a status.

## Fake and tests

`fake/server.ts` is the identity platform's token endpoint and Graph's `POST /users/{user}/events`, `/me/events` and
`/users/{user}/sendMail` on `kit/fake-http.ts`: tenant `contoso.onmicrosoft.com`, one client id and secret, one mailbox
`ana@contoso.com`; a wrong secret answers 401 `invalid_client`, an unknown tenant 400 `AADSTS90002`, a bad token 401
`InvalidAuthenticationToken`, `NO_PERMISSION_TOKEN` 403 `ErrorAccessDenied`, an unknown mailbox 404 `ErrorInvalidUser`,
`/me` with an app token 400; a repeated `transactionId` answers the first event. A test scripts 400, 409, quota codes,
429, 5xx, a dropped connection and a server that never answers (with the node's timeout lowered).

Each node also carries `<name>.test.json` (the cases `blokctl test` runs in an app): input refused before calling, and
`apiBase`/`authBase` at `127.0.0.1:1` answering `upstream_unavailable`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and the tenant, client id and secret to bind
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "book",
    "node": "msgraph/create-event@1",
    "inputs": {
      "user": "${request.body.organizer}",
      "subject": "${request.body.subject}",
      "start": {
        "dateTime": "${request.body.start}",
        "timeZone": "America/Sao_Paulo"
      },
      "end": {
        "dateTime": "${request.body.end}",
        "timeZone": "America/Sao_Paulo"
      },
      "attendees": [
        {
          "email": "${request.body.guest}"
        }
      ],
      "onlineMeeting": true,
      "timeZone": "America/Sao_Paulo"
    },
    "connect": {
      "msgraph": "microsoft"
    }
  },
  {
    "name": "note",
    "node": "msgraph/send-mail@1",
    "inputs": {
      "from": "${request.body.organizer}",
      "to": [
        "${request.body.guest}"
      ],
      "subject": "${request.body.subject}",
      "text": "${book.onlineMeetingUrl}"
    },
    "connect": {
      "msgraph": "microsoft"
    }
  }
]
```

## More steps

Permissions: `Mail.Read` for the message nodes, `Files.ReadWrite.All` for files and Excel, `Sites.ReadWrite.All` for
SharePoint. A file is one of a user's OneDrive (`user`, or the signed-in user), a site's library (`siteId`) or a drive (`driveId`).

```json
{ "name": "listMessages", "node": "msgraph/list-messages@1", "inputs": { "user": "ana@contoso.com", "unreadOnly": true }, "connect": { "msgraph": "msgraph" } }
```

```json
{ "name": "getMessage", "node": "msgraph/get-message@1", "inputs": { "messageId": "m1", "withFiles": true }, "connect": { "msgraph": "msgraph" } }
```

```json
{ "name": "listFiles", "node": "msgraph/list-files@1", "inputs": { "folder": "/Relatórios 2026" }, "connect": { "msgraph": "msgraph" } }
```

```json
{ "name": "downloadFile", "node": "msgraph/download-file@1", "inputs": { "driveId": "d1", "path": "/docs/a.txt" }, "connect": { "msgraph": "msgraph" } }
```

```json
{ "name": "uploadFile", "node": "msgraph/upload-file@1", "inputs": { "path": "docs/a.txt", "contentBase64": "aGk=", "contentType": "text/plain" }, "connect": { "msgraph": "msgraph" } }
```

```json
{ "name": "readSheet", "node": "msgraph/read-sheet@1", "inputs": { "path": "crm.xlsx", "sheet": "Leads", "headers": true }, "connect": { "msgraph": "msgraph" } }
```

```json
{ "name": "appendTableRows", "node": "msgraph/append-table-rows@1", "inputs": { "path": "crm.xlsx", "table": "Leads", "rows": [ [ "bob@example.com", 5 ] ] }, "connect": { "msgraph": "msgraph" } }
```

```json
{ "name": "listItems", "node": "msgraph/list-items@1", "inputs": { "siteId": "site1", "listId": "Tickets" }, "connect": { "msgraph": "msgraph" } }
```

```json
{ "name": "createListItem", "node": "msgraph/create-list-item@1", "inputs": { "siteId": "site1", "listId": "Tickets", "fields": { "Title": "Broken" } }, "connect": { "msgraph": "msgraph" } }
```

## Changelog

### 0.2.0 - 2026-12-24

- `msgraph/list-messages@1`, `msgraph/get-message@1`, `msgraph/list-files@1`, `msgraph/download-file@1`, `msgraph/upload-file@1`, `msgraph/read-sheet@1`, `msgraph/append-table-rows@1`, `msgraph/list-items@1`, `msgraph/create-list-item@1`.

### 0.1.0 - 2026-12-20

- First release: `msgraph/create-event@1` (Outlook event, optional Teams meeting, idempotent by transactionId) and `msgraph/send-mail@1` (implements `email/send@1`), with a delegated token or client credentials.
