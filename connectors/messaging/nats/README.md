# nats

Publishes to NATS, asks its services, stores and consumes JetStream messages and keeps values in key-value buckets, with
`@nats-io/transport-node` (3.5.0). Works with nats-server 2.10 or later and Synadia Cloud.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `nats/delete-key@1` | Deletes one key of a NATS key-value bucket | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `upstream_unavailable` | `nats.write` |
| `nats/get-key@1` | Reads one key of a NATS key-value bucket, with its revision for a later nats/set-key@1 with ifRevision | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `upstream_unavailable` | `network.read` |
| `nats/list-keys@1` | Lists the keys of a NATS key-value bucket, all or those a filter matches (* one part, > the rest), in name order | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `upstream_unavailable` | `network.read` |
| `nats/listen@1` | The source of a stream trigger: consumes a JetStream stream with a durable consumer, created when it is missing, and acknowledges each message only once the app's database holds it | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `upstream_unavailable` | `stream.source` |
| `nats/publish@1` | Publishes one message on a NATS subject to whoever listens now; nobody listening is no error | `invalid_input`, `unauthorized`, `forbidden`, `upstream_unavailable`, `nats_not_sent` | `nats.publish` |
| `nats/publish-to-stream@1` | Stores one message in the JetStream stream that takes the subject, and waits until the server has it | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `quota_exceeded`, `upstream_unavailable` | `nats.publish` |
| `nats/request@1` | Asks a NATS service: sends a message and waits for the first reply | `invalid_input`, `unauthorized`, `forbidden`, `provider_rejected`, `timeout`, `upstream_unavailable`, `nats_not_sent` | `nats.publish` |
| `nats/set-key@1` | Writes one key of a NATS key-value bucket | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `quota_exceeded`, `upstream_unavailable` | `nats.write` |

## Steps

```json
{"name": "store", "node": "nats/publish-to-stream@1", "inputs": {"subject": "orders.new", "message": {"id": 1}}, "connect": {"nats": "nats"}}
```

```json
{"name": "price", "node": "nats/request@1", "inputs": {"subject": "prices.get", "message": {"sku": "a1"}, "replyFormat": "json", "atLeastOnce": true}, "connect": {"nats": "nats"}}
```

```json
{"name": "theme", "node": "nats/get-key@1", "inputs": {"bucket": "settings", "key": "app.theme"}, "connect": {"nats": "nats"}}
```

## Run a workflow for each message

`nats/listen@1` is the `source` of a `stream` trigger (BLOK 3.0.0-beta.27, run with `serve --workers` or
`dev --workers`):

```json
"trigger": {"stream": {"name": "orders", "group": "app", "maxAttempts": 10, "source": {"node": "nats/listen@1", "inputs": {"stream": "ORDERS", "consumer": "app-orders", "format": "json"}, "connect": {"nats": "nats"}}}}
```

Each message is stored in the app's database, then acknowledged, then run: a `kill -9` in the middle loses none, and one
that comes again is dropped by its sequence. A run that fails is tried again up to `maxAttempts` times, then its message
goes to the stream `<name>.dead`. `blokctl stream ls` shows what is still to run.

- The JetStream stream has to exist (`nats stream add`). The consumer is made at the first start; `from` counts only then.
- Core NATS messages that no stream keeps cannot start a workflow: make a stream that takes their subject.
- One replica listens at a time; the runs spread over the stream's `partitions`.
- The app has to stay running: the server cannot wake it.

## Sending twice

- `publish-to-stream` sends the step's key as the message id: a step that starts again stores nothing twice within the
  stream's duplicate window (2 minutes unless the stream sets `--dupe-window`).
- `publish` and `request` have no such id: a step that has started before sends nothing and answers `maybe_sent`. With
  `"atLeastOnce": true` they send again.
- `nats_not_sent` (retryable) means nothing left, or that nobody listens to the request: the retry sends (`nothingDone`).
- `set-key` with `ifRevision` that starts again and finds its own value answers that revision.

## Good to know

- `publish` answers `sent` when the server has the message, whether or not anyone listens.
- Without a stream for its subject `publish-to-stream` is `not_found`, as it is when JetStream is off.
- A message is at most 1 MB unless the server's `max_payload` says otherwise.

## Connection

`nats`, provider `nats`:

- `url`: The server's nats:// or tls:// URL. Several of one cluster go with commas between them.
- `user`: Optional. The user.
- `password`: Optional. The password (secret).
- `token`: Optional. A token instead of user and password (secret).
- `creds`: Optional. The whole text of a .creds file, as Synadia Cloud gives (secret).
- `ca`: Optional. The PEM certificate authority of a server whose certificate is private.

```bash
blokctl connection add nats --name nats --field url=nats://<host>:4222 --field user=<user> --field password=<password>
```

The app installs the driver: `bun add @nats-io/transport-node@3.5.0 @nats-io/jetstream@3.5.0 @nats-io/kv@3.5.0`.

## Fake and tests

`fake/server.ts` starts nats-server 2 in Docker (`kit/docker.ts`) on a free port of 127.0.0.1, and removes that one
container at the end. The tests need Docker.

```bash
bun test             # from this folder
bun run fake         # the server alone: prints the connection to bind; Ctrl-C removes it
```

## Changelog

- 0.1.0: first release.
