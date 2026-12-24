# pushbullet

Send notes and links to your phone and browser with Pushbullet.

| Node | What it does | Effects |
|---|---|---|
| `pushbullet/send-push@1` | Sends a note, or a link when there is a url. A retry with the same step sends it once. `{body, title?, url?, email?, deviceId?, channelTag?, guid?}` → `{id}` | `pushbullet.send` |
| `pushbullet/list-devices@1` | Lists the devices a push can go to. `{}` → `{devices}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Pushbullet's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`pushbullet`, provider `pushbullet`:

- `accessToken`: An access token (secret): Settings, Account.
- `apiBase`: Optional. Default https://api.pushbullet.com; the tests point it at the fake.

```bash
blokctl connection add pushbullet --name pushbullet --field accessToken=<accessToken>
```

## Steps

```json
{ "name": "sendPush", "node": "pushbullet/send-push@1", "inputs": { "title": "Backup", "body": "Done", "url": "https://example.com", "guid": "g1" }, "connect": { "pushbullet": "pushbullet" } }
```

```json
{ "name": "listDevices", "node": "pushbullet/list-devices@1", "inputs": {}, "connect": { "pushbullet": "pushbullet" } }
```

## Use it

`examples/pushbullet-send-push.json` is ejected as `workflows/v1/pushbullet-send-push/pushbullet-send-push.json`: `POST /pushbullet/send-push` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.pushbullet.com) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
