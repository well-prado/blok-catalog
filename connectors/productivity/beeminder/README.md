# beeminder

Add datapoints to Beeminder goals and see how much time is left.

| Node | What it does | Effects |
|---|---|---|
| `beeminder/add-datapoint@1` | Adds a datapoint to a goal. A retry of the step adds it once. `{goal, value, comment?, at?, requestId?}` → `{id, value, day}` | `beeminder.write` |
| `beeminder/get-goal@1` | Reads a goal: when it derails and what is needed before. `{goal}` → `{slug, title, safeDays, losesAt, needed, pledge, todayDone}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Beeminder's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`beeminder`, provider `beeminder`:

- `username`: Your Beeminder user.
- `authToken`: The personal auth token (secret): beeminder.com/api/v1/auth_token.json.
- `apiBase`: Optional. Default https://www.beeminder.com/api/v1; the tests point it at the fake.

```bash
blokctl connection add beeminder --name beeminder --field username=<username> --field authToken=<authToken>
```

## Steps

```json
{ "name": "addDatapoint", "node": "beeminder/add-datapoint@1", "inputs": { "goal": "weight", "value": 130.1, "comment": "ok", "requestId": "r1" }, "connect": { "beeminder": "beeminder" } }
```

```json
{ "name": "getGoal", "node": "beeminder/get-goal@1", "inputs": { "goal": "run" }, "connect": { "beeminder": "beeminder" } }
```

## Use it

`examples/beeminder-add-datapoint.json` is ejected as `workflows/v1/beeminder-add-datapoint/beeminder-add-datapoint.json`: `POST /beeminder/add-datapoint` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://api.beeminder.com) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
