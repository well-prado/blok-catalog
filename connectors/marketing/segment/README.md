# segment

Send events and people to Segment, once each however often the step is retried.

| Node | What it does | Effects |
|---|---|---|
| `segment/track@1` | Records that a user did something. `{event, userId?, anonymousId?, properties?, timestamp?}` → `{accepted}` | `segment.event` |
| `segment/identify@1` | Says who a user is. `{userId?, anonymousId?, traits, timestamp?}` → `{accepted}` | `segment.event` |

Errors are the catalog's common codes (STANDARD.md), the message in Segment's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`segment`, provider `segment`:

- `writeKey`: The HTTP API source's write key (secret).
- `apiBase`: Optional. Default https://api.segment.io; https://events.eu1.segmentapis.com for a workspace in Europe.

```bash
blokctl connection add segment --name segment --field writeKey=<writeKey>
```

The step's key goes as `messageId`: Segment drops a second event with the same one. Segment answers 200 to any event it can read, even one
your plan or your schema later refuses: look at the source's debugger when one does not show.

## Steps

```json
{ "name": "track", "node": "segment/track@1", "inputs": { "userId": "u1", "event": "Order Completed", "properties": { "total": 12.5 } }, "connect": { "segment": "segment" } }
```

```json
{ "name": "identify", "node": "segment/identify@1", "inputs": { "userId": "u1", "traits": { "plan": "pro" } }, "connect": { "segment": "segment" } }
```

## Use it

`examples/segment-track.json` is ejected as `workflows/v1/segment-track/segment-track.json`: `POST /segment/track` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://www.twilio.com/docs/segment/connections/sources/catalog/libraries/server/http-api) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
