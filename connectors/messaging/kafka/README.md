# kafka

Writes to Apache Kafka and reads from it with `@platformatic/kafka` (2.24.0), a client in plain JavaScript. It speaks to Kafka 3.5 and newer, and to services with Kafka's protocol (Redpanda, Confluent Cloud, Amazon MSK with SCRAM).

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `kafka/listen@1` | The source of a `stream` trigger: a workflow runs for each record of a topic | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `provider_rejected`, `upstream_unavailable` | `stream.source` |
| `kafka/produce@1` | Writes up to 1000 records to a Kafka topic and waits until every in-sync replica has them | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `provider_rejected`, `upstream_unavailable`, `kafka_not_sent` | `kafka.write` |
| `kafka/read@1` | Reads records from a Kafka topic starting at the offsets it is given and answers next, the offsets to go on from | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `provider_rejected`, `upstream_unavailable` | none |

## Steps

```json
{"name": "event", "node": "kafka/produce@1", "inputs": {"topic": "orders", "records": [{"key": "${request.body.id}", "value": "${request.body}"}]}, "connect": {"kafka": "kafka"}}
```

```json
{"name": "new", "node": "kafka/read@1", "inputs": {"topic": "orders", "offsets": [{"partition": 0, "offset": "42"}], "maxRecords": 100, "format": "json"}, "connect": {"kafka": "kafka"}}
```

## Run a workflow for each message

`kafka/listen@1` is the `source` of a `stream` trigger (BLOK 3.0.0-beta.27, run with `serve --workers` or
`dev --workers`):

```json
"trigger": {"stream": {"name": "kafka-orders", "group": "app", "partitions": 3, "maxAttempts": 10, "source": {"node": "kafka/listen@1", "inputs": {"topic": "orders", "format": "json"}, "connect": {"kafka": "kafka"}}}}
```

Each message is stored in the app's database, then acknowledged, then run: a `kill -9` in the middle loses none. A run
that fails is tried again up to `maxAttempts` times, then its message goes to the stream `<name>.dead`. `blokctl stream ls`
shows what is still to run.

- `request.body` is `partition`, `offset`, `key`, `value`, `headers` and `timestamp`.
- Each record runs once: its offset is stored in the same transaction as the record. Records of one key run in order.
- It joins no consumer group, so Kafka's own tools show no lag for it. `from` (`earliest` by default, or `latest`) counts
  only the first time.
- One replica listens at a time; the runs spread over the stream's `partitions`.
- A batch of messages has to fit in 16 MiB, about 12 MB of text.
- The app has to stay running: the broker cannot wake it.

## Sending twice

A step that has started before writes nothing and answers `maybe_sent`, since Kafka takes no idempotency key. With
`"atLeastOnce": true` it sends again with the same
`blok-message-id` header on each record, so the consumer can drop the repeat.

`kafka_not_sent` (retryable) means no record left, so the retry writes (`nothingDone`). A batch that spans partitions is not
one transaction: when one partition refuses its records, the others may have been written.

## Reading

`read` joins no consumer group and commits nothing. It answers `next`; keep it in the app's database and pass it as
`offsets`. Save `next` in the same `transaction` as the work and each record counts once, whatever crashes. To run a
workflow for each record use `listen`; `read` fits a batch now and then. An offset the topic has already deleted fails with `conflict`.

## Good to know

- Topics are never created by a mistyped name: `not_found`.
- Offsets are text: Kafka's go beyond what a JSON number holds.
- `tls` is `verify` by default; a local broker without TLS needs `off`.

## Connection

`kafka`, provider `kafka`:

- `brokers`: The brokers, host:port, separated by commas.
- `tls`: Optional. verify (default), no-verify (TLS, any certificate) or off.
- `ca`: Optional. The PEM certificate authority of a server whose certificate is private (RDS, DigitalOcean, Aiven).
- `user`: Optional. The SASL user, or Confluent Cloud's API key.
- `password`: The SASL password or API secret (secret).
- `mechanism`: Optional. PLAIN (default), SCRAM-SHA-256 or SCRAM-SHA-512.

```bash
blokctl connection add kafka --name kafka --field brokers=<host>:9092 --field user=<user> --field password=<password> --field mechanism=SCRAM-SHA-512
```

The app installs the driver: `bun add @platformatic/kafka@2.24.0`.

## Fake and tests

`fake/server.ts` starts apache/kafka:4.1.0 with a SASL login in Docker (`kit/docker.ts`) on a free port of 127.0.0.1, and removes that one container at
the end. The tests need Docker.

```bash
bun test             # from this folder
bun run fake         # the server alone: prints the connection to bind; Ctrl-C removes it
```

## Changelog

- 0.2.0: `kafka/listen@1`.
- 0.1.0: first release.
