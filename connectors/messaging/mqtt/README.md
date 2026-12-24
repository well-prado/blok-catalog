# mqtt

Publishes to an MQTT broker and reads retained messages, with `mqtt` (5.18.1): Mosquitto, HiveMQ, EMQX, Home Assistant.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `mqtt/listen@1` | The source of a `stream` trigger: a workflow runs for each message of the topics | `invalid_input`, `unauthorized`, `forbidden`, `quota_exceeded`, `upstream_unavailable` | `stream.source` |
| `mqtt/publish@1` | Publishes one message to an MQTT topic, with QoS 1 by default | `invalid_input`, `unauthorized`, `forbidden`, `quota_exceeded`, `upstream_unavailable`, `mqtt_not_sent` | `mqtt.publish` |
| `mqtt/read-retained@1` | Reads the last retained message of every MQTT topic the filters match (+ one level, # the rest): a device's state, a sensor's last value | `invalid_input`, `unauthorized`, `forbidden`, `quota_exceeded`, `upstream_unavailable` | none |

## Steps

```json
{"name": "on", "node": "mqtt/publish@1", "inputs": {"topic": "home/kitchen/light/set", "message": "on"}, "connect": {"mqtt": "mqtt"}}
```

```json
{"name": "state", "node": "mqtt/read-retained@1", "inputs": {"topics": ["home/+/light"], "format": "json"}, "connect": {"mqtt": "mqtt"}}
```

## Run a workflow for each message

`mqtt/listen@1` is the `source` of a `stream` trigger (BLOK 3.0.0-beta.27, run with `serve --workers` or
`dev --workers`):

```json
"trigger": {"stream": {"name": "readings", "group": "app", "maxAttempts": 10, "source": {"node": "mqtt/listen@1", "inputs": {"topics": ["home/+/temperature"], "clientId": "home-readings", "format": "json"}, "connect": {"mqtt": "mqtt"}}}}
```

Each message is stored in the app's database, then acknowledged, then run: a `kill -9` in the middle loses none. A run
that fails is tried again up to `maxAttempts` times, then its message goes to the stream `<name>.dead`. `blokctl stream ls`
shows what is still to run.

- `request.body` is `topic`, `value` and `qos`.
- `clientId` names the session at the broker, which keeps the messages while the app is down: do not change it, and give
  each stream its own. How long and how many it keeps is the broker's setting (Mosquitto: 1000 messages by default).
- A message may run twice after a crash: MQTT gives it no id that lasts. A message published with QoS 0 may be lost
  before it reaches the app.
- One replica listens at a time; the runs spread over the stream's `partitions`.
- A batch of messages has to fit in 16 MiB, about 12 MB of text.
- The app has to stay running: the broker cannot wake it.

## Sending twice

A step that has started before publishes nothing and answers `maybe_sent`, since MQTT takes no idempotency key. With
`"atLeastOnce": true` it sends again, which is
harmless for a state (`on`) and not for a command (`toggle`).

`mqtt_not_sent` (retryable) means the connection never opened: nothing left, so the retry publishes (`nothingDone`).

## Good to know

- QoS 1 and 2 wait for the broker; QoS 0 has no answer, so a lost message is not seen.
- MQTT 3.1.1 brokers drop a message to a topic the user may not use without a word. With `version` 5 they say so
  (`forbidden`).
- `read-retained` sees only messages published with `retain`. To act on each message use `listen`.

## Connection

`mqtt`, provider `mqtt`:

- `url`: The broker's mqtt://, mqtts://, ws:// or wss:// URL.
- `user`: Optional. The user.
- `password`: Optional. The password (secret).
- `clientId`: Optional. Default a new one for each call; a broker lets one connection at a time use an id.
- `version`: Optional. 4 (MQTT 3.1.1, default) or 5.
- `ca`: Optional. The PEM certificate authority of a server whose certificate is private (RDS, DigitalOcean, Aiven).

```bash
blokctl connection add mqtt --name mqtt --field url=mqtts://<host>:8883 --field user=<user> --field password=<password>
```

The app installs the driver: `bun add mqtt@5.18.1`.

## Fake and tests

`fake/server.ts` starts Mosquitto 2 in Docker (`kit/docker.ts`) on a free port of 127.0.0.1, and removes that one container at
the end. The tests need Docker.

```bash
bun test             # from this folder
bun run fake         # the server alone: prints the connection to bind; Ctrl-C removes it
```

## Changelog

- 0.2.0: `mqtt/listen@1`.
- 0.1.0: first release.
