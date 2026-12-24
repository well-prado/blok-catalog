# gong

List the calls Gong recorded and read what was said in them.

| Node | What it does | Effects |
|---|---|---|
| `gong/list-calls@1` | Lists the calls of a period, a page at a time. `{from, to, workspaceId?, cursor?}` → `{calls, total, cursor}` | none |
| `gong/get-transcript@1` | Reads what was said in a call, one turn after the other. `{callId}` → `{turns, text}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Gong's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`gong`, provider `gong`:

- `accessKey`: The API access key.
- `accessKeySecret`: Its secret (secret).
- `apiBase`: Optional. Default https://api.gong.io; the tests point it at the fake.

```bash
blokctl connection add gong --name gong --field accessKey=<accessKey> --field accessKeySecret=<accessKeySecret>
```

## Steps

```json
{ "name": "listCalls", "node": "gong/list-calls@1", "inputs": { "from": "2026-01-01T00:00:00Z", "to": "2026-01-02T00:00:00Z" }, "connect": { "gong": "gong" } }
```

```json
{ "name": "getTranscript", "node": "gong/get-transcript@1", "inputs": { "callId": "7782" }, "connect": { "gong": "gong" } }
```

## Use it

`examples/gong-list-calls.json` is ejected as `workflows/v1/gong-list-calls/gong-list-calls.json`: `POST /gong/list-calls` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://help.gong.io/docs/what-the-gong-api-provides) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
