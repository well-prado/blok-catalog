# gmail

Sends, answers, reads, drafts, labels and trashes email in a Gmail account through the Gmail API v1, over plain `fetch` (no googleapis
package).

| Node | What it does | Effects |
|---|---|---|
| `gmail/send@1` | `users.messages.send`: `{to, subject, text?, html?, cc?, bcc?, replyTo?, from?, attachments?: [{filename, contentBase64, contentType?}]}` → `{status: "sent", to, messageId, threadId, id, provider: "gmail"}`; `to`, `cc` and `bcc` are one line of addresses or a list. Builds the RFC 2822 message (text, html, or both as `multipart/alternative`; UTF-8 bodies in base64, a non-ASCII subject as an RFC 2047 word) and sends it base64url-encoded as `raw`. Implements `email/send@1` | `gmail.send` |
| `gmail/list-messages@1` | `users.messages.list`: `{query?, maxResults?, pageToken?}` → `{messages: [{id, threadId}], nextPageToken?, resultSizeEstimate}`, newest first. `query` is Gmail's search box syntax | none |
| `gmail/get-message@1` | Reads a message: its addresses, subject, text, HTML and what is attached. `{messageId}` → `{id, threadId, from, to, cc, subject, date, receivedAt, text, html, snippet, labelIds, attachments}` | none |
| `gmail/get-attachment@1` | Downloads an attachment of up to 5 MB. `{messageId, attachmentId}` → `{contentBase64, size}` | none |
| `gmail/reply@1` | Answers a message in its thread, to whoever it says to answer. `{messageId, text?, html?, to?, cc?, from?}` → `{status, messageId?, threadId?, to?}` | `gmail.send` |
| `gmail/create-draft@1` | Writes a draft for a person to check and send, a new message or an answer in a thread. `{to?, subject?, replyToMessageId?, text?, html?, cc?, bcc?, attachments?}` → `{status, draftId?, messageId?}` | `gmail.draft` |
| `gmail/modify-labels@1` | Adds and removes a message's labels. Removing UNREAD marks it read, removing INBOX archives it. `{messageId, add?, remove?}` → `{id, labelIds}` | `gmail.modify` |
| `gmail/list-labels@1` | Lists the account's labels and their ids. `{}` → `{labels}` | none |
| `gmail/get-thread@1` | Reads a whole conversation, each message as plain text, oldest first. `{threadId}` → `{threadId, subject, messages}` | none |
| `gmail/list-threads@1` | Lists conversations a Gmail search finds, newest first. `{query?, labelIds?, limit?, pageToken?}` → `{threads, nextPageToken}` | none |
| `gmail/trash-message@1` | Moves a message or a whole conversation to the trash, or back. Gmail empties the trash after 30 days. `{messageId?, threadId?, restore?}` → `{trashed}` | `gmail.write` |
| `gmail/create-label@1` | Creates a label. One that is there already is answered, not repeated. `{name}` → `{labelId, created}` | `gmail.write` |
| `gmail/send-draft@1` | Sends a draft, for example one a person has read and approved. `{draftId}` → `{status, messageId?, threadId?}` | `gmail.send` |
| `gmail/list-new-messages@1` | Lists the messages that arrived since a point in the mailbox's history, for a workflow that runs on a schedule. `{historyId?, labelId?}` → `{messages, historyId}` | none |
| `gmail/listen@1` | Runs a workflow for each new message of a Gmail mailbox. The `source` of a `stream` trigger. | `stream.source` |

Errors are the catalog's common codes (`STANDARD.md`), each in Google's words and never with the token:

- `invalid_input`: a line break in `to`, `cc`, `bcc`, `replyTo`, `from` or `subject` (it would let the caller add
  headers of its own), an empty `to`, or neither `text` nor `html`: nothing is sent. Also Gmail's 400 (`Invalid To
  header`).
- `unauthorized`: 401, the token expired or was revoked. Refresh it and retry.
- `forbidden`: 403, a token without the scope.
- `not_found`: 404; `conflict`: 409.
- `quota_exceeded`: a 403 `dailyLimitExceeded`, the account's daily sending limit. Not retried.
- `rate_limited` (retryable): 429, or a 403 whose reason is `rateLimitExceeded` / `userRateLimitExceeded`.
- `upstream_unavailable` (retryable): a refused or dropped connection, a 5xx. After a send it says the message may
  have been sent.
- `timeout`: no answer in 30 s. Retryable for `list-messages` (a read); for `send` the message may have been sent.

`send` implements `email/send@1` (`interfaces/email/send@1.json`): `id` is Gmail's message id (empty when
`maybe_sent`). `from` must be the account's address or one of its send-as aliases; Gmail puts the account's address
in place of any other.

## Example step

```json
{
  "name": "mail",
  "node": "gmail/send@1",
  "inputs": { "to": ["${request.body.email}"], "subject": "Your receipt", "html": "<p>Thanks!</p>" },
  "connect": { "gmail": "google" }
}
```

```json
{
  "name": "unread",
  "node": "gmail/list-messages@1",
  "inputs": { "query": "is:unread newer_than:1d", "maxResults": 20 },
  "connect": { "gmail": "google" }
}
```

## Connection

`gmail`, provider `google`:

- `accessToken`: a Google OAuth 2.0 access token with `gmail.send` (to send) and `gmail.readonly` (to list; the
  `gmail.metadata` scope cannot search). Sent only as the `Authorization: Bearer` header. Mail goes out from that
  account.
- `apiBase` (optional): the fake, or a proxy. Default `https://gmail.googleapis.com`.

BLOK gets and renews the token of a connected account ([Signing in](#signing-in)), of a person or, with `--grant
jwt_bearer`, of a service account. Bound by hand, a token lives about an hour.

```bash
blokctl connection add google --name google --field accessToken=<access token>
```

## Sending twice

Gmail takes no idempotency key. So `send` and `reply` send, and `create-draft` creates, only when `ctx.stepStarts` is 1. A step that has started before (a
crash or a timeout after it began) sends nothing and answers `{"status": "maybe_sent", "to"}`: the workflow decides
whether a possible duplicate is worth a second send (`list-messages` with `in:sent to:<address>` can look first).

## Limits

Attachments of up to 5 MB each, as base64 (`storageKey` is not taken). Addresses go out as given, so a display name must be ASCII.

## Use it

`examples/gmail-send.json` is ejected as `workflows/v1/gmail-send/gmail-send.json`: `POST /mail/send` for a signed-in
caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is `messages.send` and `messages.list` on `kit/fake-http.ts`, with three messages in the inbox: a
wrong token answers 401, `NO_SCOPE_TOKEN` 403, a `To` it cannot read 400 `Invalid To header`; a sent message joins
the mailbox. Its search knows `from:`, `to:`, `subject:` and plain words. `readMessage(raw)` decodes what was sent,
for the tests. A test scripts 404, 429, a 403 rate limit, 5xx or a dropped connection.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and token, to bind as apiBase and accessToken
```

Each contract has a `<node>.test.json` beside it with the cases `blokctl test` runs without network.

## More steps

```json
{ "name": "getMessage", "node": "gmail/get-message@1", "inputs": { "messageId": "m1" }, "connect": { "gmail": "gmail" } }
```

```json
{ "name": "getAttachment", "node": "gmail/get-attachment@1", "inputs": { "messageId": "m1", "attachmentId": "att1" }, "connect": { "gmail": "gmail" } }
```

```json
{ "name": "reply", "node": "gmail/reply@1", "inputs": { "messageId": "m1", "text": "Thanks" }, "connect": { "gmail": "gmail" } }
```

```json
{ "name": "createDraft", "node": "gmail/create-draft@1", "inputs": { "to": "ana@example.com", "subject": "Invoice", "text": "Hi" }, "connect": { "gmail": "gmail" } }
```

```json
{ "name": "modifyLabels", "node": "gmail/modify-labels@1", "inputs": { "messageId": "m1", "remove": [ "UNREAD" ] }, "connect": { "gmail": "gmail" } }
```

```json
{ "name": "listLabels", "node": "gmail/list-labels@1", "inputs": {}, "connect": { "gmail": "gmail" } }
```

## More steps

`list-new-messages` is how a cron workflow watches a mailbox: the first run, with no `historyId`, answers no message and the
position to keep; each later run answers what arrived since. Gmail keeps about a week of history: an older position is
`not_found`, and the workflow starts again without one.

```json
{ "name": "getThread", "node": "gmail/get-thread@1", "inputs": { "threadId": "t1" }, "connect": { "gmail": "gmail" } }
```

```json
{ "name": "listThreads", "node": "gmail/list-threads@1", "inputs": { "query": "is:unread", "limit": 10 }, "connect": { "gmail": "gmail" } }
```

```json
{ "name": "trashMessage", "node": "gmail/trash-message@1", "inputs": { "messageId": "m1" }, "connect": { "gmail": "gmail" } }
```

```json
{ "name": "createLabel", "node": "gmail/create-label@1", "inputs": { "name": "Leads" }, "connect": { "gmail": "gmail" } }
```

```json
{ "name": "sendDraft", "node": "gmail/send-draft@1", "inputs": { "draftId": "d1" }, "connect": { "gmail": "gmail" } }
```

```json
{ "name": "listNewMessages", "node": "gmail/list-new-messages@1", "inputs": { "historyId": "100" }, "connect": { "gmail": "gmail" } }
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add google --name google-app --field clientId=... --field clientSecret=...
blokctl connection connect gmail --connector gmail
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Turn on this API in the Google Cloud project of the client. While the project's consent
screen is in Testing, Google ends the sign-in after seven days: publish it, or keep it Internal to your Workspace.

## A workflow for each new item

Each look says when the next one is (`nextAt`), and from BLOK 3.0.0-beta.43 the app may sleep until then. An older BLOK keeps it running.
When the service says it was asked too often, the next look waits as long as it asked. A changed input starts from now again.

### `gmail/listen@1`

Runs a workflow for each new message of a Gmail mailbox. It is the `source` of a `stream` trigger, run with `serve --workers` or `dev --workers`:

```json
{"trigger": {"stream": {"name": "gmail-inbox", "group": "app", "maxAttempts": 10, "source": {"node": "gmail/listen@1", "inputs": {}, "connect": {"gmail": "gmail"}}}}}
```

`${request.body}` is {id, threadId, from, to, subject, receivedAt, snippet, labelIds}; gmail/get-message@1 reads the rest. The first time it starts from now, and a crash loses and repeats none. Needs BLOK 3.0.0-beta.27. When nobody listened for a week or more, Gmail may have dropped its history: the node then searches from its last look on and says so in the log.

## Changelog

- 0.7.0: a source says when it looks next (`nextAt`), so that an app on BLOK 3.0.0-beta.43 may sleep until then (Plane CAT-115).
- 0.6.0: `gmail/listen@1`: a workflow for each new item (Plane CAT-100).
- 0.5.1: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.5.0: `gmail/create-draft@1` takes `replyToMessageId`: the draft is an answer in that message's thread.
- 0.4.0: `gmail/get-thread@1`, `gmail/list-threads@1`, `gmail/trash-message@1`, `gmail/create-label@1`, `gmail/send-draft@1` and `gmail/list-new-messages@1`.
- 0.3.0: `gmail/get-message@1`, `gmail/get-attachment@1`, `gmail/reply@1`, `gmail/create-draft@1`, `gmail/modify-labels@1`, `gmail/list-labels@1`; `send` takes `attachments`.
- 0.2.0: catalog standard v1. Errors are the common codes: `gmail_invalid_message` became `invalid_input`,
  `gmail_unauthorized` `unauthorized`, `gmail_not_found` `not_found`, `gmail_rate_limited` `rate_limited`,
  `gmail_unreachable` `upstream_unavailable`, and `gmail_refused` became `invalid_input`/`forbidden`/`conflict`/
  `quota_exceeded` by Google's status and reason; no answer in time is `timeout`. `send` implements `email/send@1`:
  new optional `from` and `bcc`, `to` and `cc` also take a list, the output adds `id` and `provider`.
  `<node>.test.json` files.
- 0.1.0: `gmail/send@1`, `gmail/list-messages@1`.
