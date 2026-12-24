# mqtt

Publishes to an MQTT broker and reads retained messages, with `mqtt` (5.18.1): Mosquitto, HiveMQ, EMQX, Home Assistant.

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `mqtt/publish@1` | Publishes one message to an MQTT topic, with QoS 1 by default | `invalid_input`, `unauthorized`, `forbidden`, `quota_exceeded`, `upstream_unavailable`, `mqtt_not_sent` | `mqtt.publish` |
| `mqtt/read-retained@1` | Reads the last retained message of every MQTT topic the filters match (+ one level, # the rest): a device's state, a sensor's last value | `invalid_input`, `unauthorized`, `forbidden`, `quota_exceeded`, `upstream_unavailable` | none |

## Steps

```json
{"name": "on", "node": "mqtt/publish@1", "inputs": {"topic": "home/kitchen/light/set", "message": "on"}, "connect": {"mqtt": "mqtt"}}
```

```json
{"name": "state", "node": "mqtt/read-retained@1", "inputs": {"topics": ["home/+/light"], "format": "json"}, "connect": {"mqtt": "mqtt"}}
```

## Sending twice

A step that has started before publishes nothing and answers `maybe_sent`, since MQTT takes no idempotency key. With
`"atLeastOnce": true` it sends again, which is
harmless for a state (`on`) and not for a command (`toggle`).

`mqtt_not_sent` (retryable) means the connection never opened: nothing left, so the retry publishes (`nothingDone`).

## Good to know

- QoS 1 and 2 wait for the broker; QoS 0 has no answer, so a lost message is not seen.
- MQTT 3.1.1 brokers drop a message to a topic the user may not use without a word. With `version` 5 they say so
  (`forbidden`).
- `read-retained` sees only messages published with `retain`. BLOK has no MQTT trigger yet: to act on each message, let the
  broker's own bridge or rule engine call the app over HTTP.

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

- 0.1.0: first release.
