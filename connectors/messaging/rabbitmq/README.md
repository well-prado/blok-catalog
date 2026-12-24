# rabbitmq

Publishes to RabbitMQ and reads what waits in a queue, with `amqplib` (2.4.4). For jobs between parts of one BLOK app, `queue/enqueue@1` needs no broker.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `rabbitmq/get-messages@1` | Reads up to limit messages waiting in a RabbitMQ queue | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `upstream_unavailable` | `rabbitmq.consume` |
| `rabbitmq/listen@1` | The source of a `stream` trigger: a workflow runs for each message of a queue | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `upstream_unavailable` | `stream.source` |
| `rabbitmq/publish@1` | Publishes one persistent message to a RabbitMQ exchange, or straight to a queue, and waits for the broker's confirm; a message no queue takes fails with not_found | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `provider_rejected`, `upstream_unavailable`, `rabbitmq_not_sent` | `rabbitmq.publish` |

## Steps

```json
{"name": "notify", "node": "rabbitmq/publish@1", "inputs": {"exchange": "orders", "routingKey": "order.paid", "message": {"id": "${request.body.id}"}}, "connect": {"rabbitmq": "rabbitmq"}}
```

```json
{"name": "waiting", "node": "rabbitmq/get-messages@1", "inputs": {"queue": "orders-dead", "limit": 20, "format": "json"}, "connect": {"rabbitmq": "rabbitmq"}}
```

## Run a workflow for each message

`rabbitmq/listen@1` is the `source` of a `stream` trigger (BLOK 3.0.0-beta.27, run with `serve --workers` or
`dev --workers`):

```json
"trigger": {"stream": {"name": "rabbitmq-orders", "group": "app", "maxAttempts": 10, "source": {"node": "rabbitmq/listen@1", "inputs": {"queue": "orders", "format": "json"}, "connect": {"rabbitmq": "rabbitmq"}}}}
```

Each message is stored in the app's database, then acknowledged, then run: a `kill -9` in the middle loses none. A run
that fails is tried again up to `maxAttempts` times, then its message goes to the stream `<name>.dead`. `blokctl stream ls`
shows what is still to run.

- `request.body` is `value`, `messageId`, `routingKey` and `headers`.
- A message with a `messageId` (`rabbitmq/publish@1` always sets one) runs once. One without may run twice after a crash:
  the broker sends it again and nothing tells the copy.
- One replica listens at a time; the runs spread over the stream's `partitions`.
- A batch of messages has to fit in 16 MiB, about 12 MB of text.
- The app has to stay running: the broker cannot wake it.

## Sending twice

A step that has started before sends nothing and answers `maybe_sent`, since RabbitMQ takes no idempotency key. With
`"atLeastOnce": true` it sends again with the same `messageId`, so
the consumer can drop the repeat.

`rabbitmq_not_sent` (retryable) means the connection never opened: nothing left, so the retry sends (`nothingDone`).

## Good to know

- `publish` waits for the broker's confirm. A message that no queue takes fails with `not_found` instead of vanishing. A
  full queue that rejects it fails with `provider_rejected`.
- The nodes do not declare queues or exchanges: they belong to whoever runs the broker.
- `get-messages` only looks, unless `remove` is on. With `remove`, a crash between that step and the next loses the
  messages: for work that may not be lost use `listen`.

## Connection

`rabbitmq`, provider `rabbitmq`:

- `url`: The amqp:// or amqps:// URL with its user, password and virtual host (secret).
- `ca`: Optional. The PEM certificate authority of a server whose certificate is private (RDS, DigitalOcean, Aiven).

```bash
blokctl connection add rabbitmq --name rabbitmq --field url=amqps://<user>:<password>@<host>/<virtual host>
```

The app installs the driver: `bun add amqplib@2.4.4`.

## Fake and tests

`fake/server.ts` starts rabbitmq:4 in Docker (`kit/docker.ts`) on a free port of 127.0.0.1, and removes that one container at
the end. The tests need Docker.

```bash
bun test             # from this folder
bun run fake         # the server alone: prints the connection to bind; Ctrl-C removes it
```

## Changelog

- 0.2.0: `rabbitmq/listen@1`.
- 0.1.0: first release.
