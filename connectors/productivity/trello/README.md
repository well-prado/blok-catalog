# trello

Create, change, list and comment on Trello cards through the Trello REST API.

| Node | What it does | Effects |
|---|---|---|
| `trello/create-card@1` | Creates a card in a list. `{listId, name, description?, due?, labelIds?, memberIds?, position?}` → `{status, id?, url?}` | `trello.write` |
| `trello/update-card@1` | Changes a card, moves it to another list, or archives it. Repeating it writes the same values again. `{cardId, name?, description?, listId?, due?, archived?}` → `{id, listId, archived, url}` | `trello.write` |
| `trello/list-cards@1` | Lists the open cards of a board or of one list. `{boardId?, listId?}` → `{cards}` | none |
| `trello/add-comment@1` | Comments on a card. `{cardId, text}` → `{status, id?}` | `trello.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Trello's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`trello`, provider `trello`:

- `key`: The Power-Up's API key.
- `token`: A token of the user who authorized it (secret).
- `apiBase`: Optional. Default https://api.trello.com; the tests point it at the fake.

```bash
blokctl connection add trello --name trello --field key=<key> --field token=<token>
```

## Writing twice

Trello takes no idempotency key. So `create-card`, `add-comment` act only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened.

## Steps

```json
{ "name": "createCard", "node": "trello/create-card@1", "inputs": { "listId": "l1", "name": "Call Ada", "position": "top" }, "connect": { "trello": "trello" } }
```

```json
{ "name": "updateCard", "node": "trello/update-card@1", "inputs": { "cardId": "c1", "listId": "l1" }, "connect": { "trello": "trello" } }
```

```json
{ "name": "listCards", "node": "trello/list-cards@1", "inputs": { "boardId": "b1" }, "connect": { "trello": "trello" } }
```

```json
{ "name": "addComment", "node": "trello/add-comment@1", "inputs": { "cardId": "c1", "text": "Done" }, "connect": { "trello": "trello" } }
```

## Use it

`examples/trello-create-card.json` is ejected as `workflows/v1/trello-create-card/trello-create-card.json`: `POST /trello/create-card` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.atlassian.com/cloud/trello/rest/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
