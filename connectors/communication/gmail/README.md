# gmail

Sends email and lists messages in a Gmail account through the Gmail API v1, over plain `fetch` (no googleapis
package).

| Node | What it does | Effects |
|---|---|---|
| `gmail/send@1` | `users.messages.send`: `{to, subject, text?, html?, cc?, replyTo?}` → `{status: "sent", to, messageId, threadId}`. Builds the RFC 2822 message (text, html, or both as `multipart/alternative`; UTF-8 bodies in base64, a non-ASCII subject as an RFC 2047 word) and sends it base64url-encoded as `raw` | `gmail.send` |
| `gmail/list-messages@1` | `users.messages.list`: `{query?, maxResults?, pageToken?}` → `{messages: [{id, threadId}], nextPageToken?, resultSizeEstimate}`, newest first. `query` is Gmail's search box syntax | none |

Errors, each in Google's words and never with the token:

- `gmail_invalid_message` (send): a line break in `to`, `cc`, `replyTo` or `subject` (it would let the caller add
  headers of its own, such as a `Bcc`), or neither `text` nor `html`. Nothing is sent.
- `gmail_unauthorized`: 401, the token expired or was revoked. Refresh it and retry.
- `gmail_refused`: another 4xx: an address Gmail cannot read (`Invalid To header`), a token without the scope (403).
- `gmail_not_found`: 404.
- `gmail_rate_limited`: 429, or a 403 whose reason is `rateLimitExceeded` / `userRateLimitExceeded`.
- `gmail_unreachable`: no answer, a dropped connection, a 5xx. After a send it says the message may have been sent.

## Connection

`gmail`, provider `google`:

- `accessToken`: a Google OAuth 2.0 access token with `gmail.send` (to send) and `gmail.readonly` (to list; the
  `gmail.metadata` scope cannot search). Sent only as the `Authorization: Bearer` header. Mail goes out from that
  account.
- `apiBase` (optional): the fake, or a proxy. Default `https://gmail.googleapis.com`.

Getting and refreshing the token (a user's consent and refresh token, or a Workspace service account with
domain-wide delegation) is out of scope for v0.1: the app does it and binds the current token. An access token lives
about an hour, so an app that holds one for longer refreshes it on `gmail_unauthorized`.

```bash
blokctl connection add google --name google --field accessToken=<access token>
```

## Sending twice

Gmail takes no idempotency key. So `send` sends only when `ctx.stepStarts` is 1. A step that has started before (a
crash or a timeout after it began) sends nothing and answers `{"status": "maybe_sent", "to"}`: the workflow decides
whether a possible duplicate is worth a second send (`list-messages` with `in:sent to:<address>` can look first).

## Limits

No attachments. Addresses go out as given, so a display name must be ASCII.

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
