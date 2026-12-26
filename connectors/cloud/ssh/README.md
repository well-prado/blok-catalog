# ssh

Runs a command on a server over SSH with `ssh2` (1.17.0): restart a service, start a backup, ask a machine how it is.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `ssh/check-connection@1` | Signs in and answers the names of the commands the connection allows; runs none | `unauthorized`, `ssh_not_sent` | none |
| `ssh/run-command@1` | Runs one command of the connection's list | `invalid_input`, `unauthorized`, `forbidden`, `ssh_maybe_ran`, `upstream_unavailable`, `ssh_not_sent`, `ssh_command_failed` | `ssh.exec` |

## Steps

```json
{"name": "usage", "node": "ssh/run-command@1", "inputs": {"command": "disk", "repeatable": true}, "connect": {"ssh": "ssh"}}
```

```json
{"name": "ready", "node": "ssh/check-connection@1", "connect": {"ssh": "ssh"}}
```

## The list of commands

What may run is written in the connection, not in a workflow and never in a request:

```json
{ "restart": "systemctl restart shop", "disk": "df -h /", "import": "/opt/shop/import --from-stdin" }
```

A step names one (`"command": "restart"`). There is no way to pass arguments, so text from a person cannot become a part of a
command. When a command needs data, write a program on the server that reads it from its standard input, and send it in
`stdin`:

- the program must treat what it reads as data. A command such as `sh`, `bash -s` or `xargs` runs it instead: never put
  one on the list with a `stdin` that comes from outside;
- for two or three known variations, list two or three commands.

The server has the last word: give the app a user of its own, with only the rights its commands need. In that user's
`authorized_keys`, `restrict,command="..."` limits the key to one command even if it leaks.

## Good to know

- **It starts once.** When the connection drops midway nobody can know whether the command ended, so the answer is
  `ssh_maybe_ran` and BLOK does not start it again. For a command that can run twice, say `"repeatable": true`: the error is then
  `upstream_unavailable`, and a durable run tries again.
- `ssh_not_sent`: the server did not answer before anything ran. A durable run tries again by itself.
- A code other than 0 fails with `ssh_command_failed`; `${error.details}` has `exitCode`, `signal` and the end of `stdout` and
  `stderr`. With `"allowFailure": true` the step answers them instead.
- After `timeoutSeconds` (60 by default) the node stops waiting and hangs up; the command may go on at the server. Put a
  limit in the command itself (`timeout 60 ...`) when that matters.
- 1 MB of `stdout` and 1 MB of `stderr` are kept (`truncated` says there was more). What a command prints is kept by the run
  while it is open, so do not print secrets.

## The server's key

`hostFingerprint` is required, so the password is never given to another server that answers in its place. Read it once and
compare it with what the server's owner says:

```bash
ssh-keyscan server.example.com | ssh-keygen -lf -     # SHA256:...
```

When it does not match, the error names the key the server showed, and nothing was sent.

## Connection

`ssh`, provider `ssh`:

- `host`: The server's host name.
- `port`: Optional. Default 22.
- `user`: The user. Give the app one of its own, with no more rights than its commands need.
- `password`: The password (secret), or use privateKey.
- `privateKey`: The user's private key in PEM or OpenSSH format (secret).
- `passphrase`: Optional. The key's passphrase (secret).
- `hostFingerprint`: The server key's SHA-256 fingerprint, SHA256:...: ssh-keyscan <host> | ssh-keygen -lf - prints it.
- `commands`: The commands the app may run, as a JSON object of name and command: {"restart": "systemctl restart shop"}.

```bash
blokctl connection add ssh --name ssh --field host=<host> --field user=<user> --field privateKey="$(cat key)" \
  --field hostFingerprint=SHA256:<...> --field commands='{"restart": "systemctl restart shop"}'
```

The app installs the driver: `bun add ssh2@1.17.0`.

## Fake and tests

`fake/server.ts` starts OpenSSH in Docker (`kit/docker.ts`) on a free port of 127.0.0.1, and removes that one container at
the end. The tests need Docker.

```bash
bun test             # from this folder
bun run fake         # the server alone: prints the connection to bind; Ctrl-C removes it
```

## Changelog

- 0.1.0: first release.
