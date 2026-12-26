# imap

Reads a mailbox over IMAP with `imapflow` (2.15.2) and `mailparser` (3.15.9): Gmail, Microsoft 365, or any mail server. To send, use the `smtp` connector.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `imap/get-message@1` | Reads one message of an IMAP mailbox, parsed: subject, people, text, html and attachments (their content too when asked, 5 MB in all) | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `quota_exceeded`, `upstream_unavailable`, `imap_too_large` | none |
| `imap/list-messages@1` | Lists the messages of an IMAP mailbox that match a filter, without their bodies, oldest first | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `quota_exceeded`, `upstream_unavailable` | none |
| `imap/move-message@1` | Moves a message to another IMAP mailbox (Done, Trash) | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `quota_exceeded`, `upstream_unavailable` | `imap.write` |
| `imap/set-flags@1` | Marks a message of an IMAP mailbox as seen, flagged or answered, or takes the mark off | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `quota_exceeded`, `upstream_unavailable` | `imap.write` |
| `imap/listen@1` | Runs a workflow for each message that arrives in an IMAP mailbox, at once where the server has IDLE. The `source` of a `stream` trigger. | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `quota_exceeded`, `upstream_unavailable` | `stream.source` |

## Steps

```json
{"name": "new", "node": "imap/list-messages@1", "inputs": {"unseen": true, "limit": 20}, "connect": {"imap": "imap"}}
```

```json
{"name": "mail", "node": "imap/get-message@1", "inputs": {"uid": 42, "attachments": true}, "connect": {"imap": "imap"}}
```

```json
{"name": "seen", "node": "imap/set-flags@1", "inputs": {"uid": 42, "seen": true}, "connect": {"imap": "imap"}}
```

```json
{"name": "file", "node": "imap/move-message@1", "inputs": {"uid": 42, "to": "Done"}, "connect": {"imap": "imap"}}
```

## Following a mailbox

IMAP numbers messages upwards. Keep `lastUid` and `uidValidity` from the last `list-messages`, and pass them as `afterUid`
and `uidValidity` from a cron: only what arrived since comes back. When `uidValidity` changes, the server has renumbered
the mailbox, the call fails with `conflict`, and the list starts again from 0. `examples/imap-inbox.json` shows the simpler way, where a
handled message is marked as seen.

## Good to know

- Gmail and Microsoft 365: Gmail takes an app password in `password`. Microsoft 365 takes only OAuth 2, in `accessToken`.
- `get-message` does not mark the message as seen: `set-flags` does, once your work is saved.
- The `html` was written by whoever sent the mail. Pass it through `html/sanitize@1` before showing it.
- Attachments come only when asked, 5 MB in all; a message over 30 MB fails with `imap_too_large`.
- `security: starttls` never sends the password when the server offers no STARTTLS.
- Each call signs in and out. Gmail allows 15 connections at a time.

## Connection

`imap`, provider `imap`:

- `host`: The IMAP server's host name.
- `port`: Optional. Default 993 for tls, 143 otherwise.
- `user`: The login, usually the address.
- `password`: The password, or an app password (secret).
- `accessToken`: Optional. Instead of the password: an OAuth 2 access token (secret), as Gmail and Microsoft 365 ask.
- `security`: Optional. tls (default), starttls (refused when the server offers none) or none.

```bash
blokctl connection add imap --name imap --field host=imap.example.com --field user=<address> --field password=<app password>
```

The app installs the driver: `bun add imapflow@2.15.2 mailparser@3.15.9`.

## Fake and tests

`fake/server.ts` starts GreenMail 2.1, a real IMAP server for tests in Docker (`kit/docker.ts`) on a free port of 127.0.0.1, and removes that one container at
the end. The tests need Docker.

```bash
bun test             # from this folder
bun run fake         # the server alone: prints the connection to bind; Ctrl-C removes it
```

## A workflow for each new item

The app has to stay running to listen, so on BLOK Cloud it does not sleep; an app that must sleep looks on a `cron` instead.

### `imap/listen@1`

Runs a workflow for each message that arrives in an IMAP mailbox, at once where the server has IDLE. It is the `source` of a `stream` trigger, run with `serve --workers` or `dev --workers`:

```json
{"trigger": {"stream": {"name": "imap-inbox", "group": "app", "maxAttempts": 10, "source": {"node": "imap/listen@1", "inputs": {}, "connect": {"imap": "imap"}}}}}
```

`${request.body}` is what imap/list-messages@1 answers for one, with mailbox and uidValidity; imap/get-message@1 reads the rest. Marks nothing as seen. The first time it starts from now, and a crash loses and repeats none. Needs BLOK 3.0.0-beta.27. When the server renumbers the mailbox (a new uidValidity), it starts again from now and says so in the log.

## Changelog

- 0.2.0: `imap/listen@1`: a workflow for each new item (Plane CAT-100).
- 0.1.0: first release.
