# sftp

Lists, reads, writes, moves and deletes files on an SFTP server with `ssh2-sftp-client` (13.0.1): a bank's return files, an ERP's exports, a partner's drop folder.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `sftp/delete-file@1` | Deletes one file of an SFTP server | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `quota_exceeded`, `provider_rejected`, `upstream_unavailable` | `sftp.write` |
| `sftp/get-file@1` | Reads one file of an SFTP server, up to 5 MB | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `quota_exceeded`, `provider_rejected`, `upstream_unavailable`, `sftp_too_large` | none |
| `sftp/list-files@1` | Lists the files and folders in one folder of an SFTP server, by name; pattern filters them (*.csv) | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `quota_exceeded`, `provider_rejected`, `upstream_unavailable` | none |
| `sftp/move-file@1` | Moves or renames one file on an SFTP server, such as to a done folder once it is handled | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `quota_exceeded`, `provider_rejected`, `upstream_unavailable`, `conflict` | `sftp.write` |
| `sftp/put-file@1` | Writes one file on an SFTP server, up to 5 MB, replacing the one that is there | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `quota_exceeded`, `provider_rejected`, `upstream_unavailable`, `sftp_too_large` | `sftp.write` |

## Steps

```json
{"name": "waiting", "node": "sftp/list-files@1", "inputs": {"folder": "return", "pattern": "*.ret"}, "connect": {"sftp": "sftp"}}
```

```json
{"name": "read", "node": "sftp/get-file@1", "inputs": {"key": "return/0001.ret", "as": "text"}, "connect": {"sftp": "sftp"}}
```

```json
{"name": "send", "node": "sftp/put-file@1", "inputs": {"key": "outgoing/0001.rem", "body": "${request.body.content}", "createFolders": true}, "connect": {"sftp": "sftp"}}
```

```json
{"name": "done", "node": "sftp/move-file@1", "inputs": {"key": "return/0001.ret", "to": "done/0001.ret", "createFolders": true}, "connect": {"sftp": "sftp"}}
```

```json
{"name": "clean", "node": "sftp/delete-file@1", "inputs": {"key": "done/0001.ret"}, "connect": {"sftp": "sftp"}}
```

## The server's key

`hostFingerprint` is required, so the password is never given to another server that answers in its place. Read it once and
compare it with what the server's owner says:

```bash
ssh-keyscan sftp.example.com | ssh-keygen -lf -     # SHA256:...
```

When it does not match, the error names the key the server showed, and nothing was sent.

## Good to know

- Every key is below the connection's `root`, and `..` is refused, so a key made from a request cannot leave it.
- `put-file` writes a hidden `.name.xxxx.part` and renames it, so whoever watches the folder never reads half a file. A
  server that forbids the rename takes `"direct": true`.
- `put-file`, `delete-file` and `move-file` are safe to repeat. For a list of files, handle each one and then `move-file` it
  to a `done` folder.
- Files go through memory: 5 MB at most (`sftp_too_large`).

## Connection

`sftp`, provider `sftp`:

- `host`: The SFTP server's host name.
- `port`: Optional. Default 22.
- `user`: The user.
- `password`: The password (secret), or use privateKey.
- `privateKey`: The user's private key in PEM or OpenSSH format (secret).
- `passphrase`: Optional. The key's passphrase (secret).
- `hostFingerprint`: The server key's SHA-256 fingerprint, SHA256:...: ssh-keyscan <host> | ssh-keygen -lf - prints it.
- `root`: Optional. The folder every key is below.

```bash
blokctl connection add sftp --name sftp --field host=<host> --field user=<user> --field password=<password> --field hostFingerprint=SHA256:<...> --field root=/upload
```

The app installs the driver: `bun add ssh2-sftp-client@13.0.1`.

## Fake and tests

`fake/server.ts` starts OpenSSH in Docker (`kit/docker.ts`) on a free port of 127.0.0.1, and removes that one container at
the end. The tests need Docker.

```bash
bun test             # from this folder
bun run fake         # the server alone: prints the connection to bind; Ctrl-C removes it
```

## Changelog

- 0.1.0: first release.
