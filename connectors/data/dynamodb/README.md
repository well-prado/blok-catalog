# dynamodb

Write, read, query and delete Amazon DynamoDB items as plain JSON.

| Node | What it does | Effects |
|---|---|---|
| `dynamodb/put-item@1` | Writes an item, over the one with the same key. `{table, item, onlyIfAbsent?}` → `{written}` | `dynamodb.write` |
| `dynamodb/get-item@1` | Reads one item by its key; null when it is not there. `{table, key, consistent?}` → `{item}` | none |
| `dynamodb/query@1` | Reads the items of one partition key, in the sort key's order, a page at a time. `{table, index?, key, sort?, descending?, limit?, cursor?}` → `{items, cursor}` | none |
| `dynamodb/delete-item@1` | Deletes one item by its key; one that is not there is no error. `{table, key}` → `{deleted}` | `dynamodb.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Amazon DynamoDB's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. AWS answers most refusals with HTTP 400 and a type: the type picks the common code.

## Connection

`dynamodb`, provider `aws`:

- `region`: The AWS region, e.g. us-east-1 or sa-east-1.
- `accessKeyId`: An IAM access key id allowed dynamodb:PutItem, GetItem, Query and DeleteItem on the tables.
- `secretAccessKey`: Its secret access key (secret).
- `sessionToken`: Optional. The session token of temporary credentials (secret).
- `apiBase`: Optional. Default https://dynamodb.<region>.amazonaws.com; the tests point it at the fake.

```bash
blokctl connection add aws --name dynamodb --field region=<region> --field accessKeyId=<accessKeyId> --field secretAccessKey=<secretAccessKey>
```

Items go in and out as plain JSON: `lib/marshal.ts` turns them into DynamoDB's typed form. A number over 2^53 loses digits: keep those as
text. A binary value is answered as its base64 text.

Every request is signed with AWS Signature Version 4 by `lib/sigv4.ts`: `node:crypto` only, no SDK.

## Steps

```json
{ "name": "putItem", "node": "dynamodb/put-item@1", "inputs": { "table": "orders", "item": { "pk": "a", "total": 12.5, "tags": [ "x" ], "paid": true, "note": null } }, "connect": { "dynamodb": "dynamodb" } }
```

```json
{ "name": "getItem", "node": "dynamodb/get-item@1", "inputs": { "table": "orders", "key": { "pk": "a" } }, "connect": { "dynamodb": "dynamodb" } }
```

```json
{ "name": "query", "node": "dynamodb/query@1", "inputs": { "table": "orders", "key": { "pk": "a" }, "sort": { "name": "sk", "op": "begins_with", "value": "2026" }, "limit": 1 }, "connect": { "dynamodb": "dynamodb" } }
```

```json
{ "name": "deleteItem", "node": "dynamodb/delete-item@1", "inputs": { "table": "orders", "key": { "pk": "a" } }, "connect": { "dynamodb": "dynamodb" } }
```

## Use it

`examples/dynamodb-put-item.json` is ejected as `workflows/v1/dynamodb-put-item/dynamodb-put-item.json`: `POST /dynamodb/put-item` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.aws.amazon.com/amazondynamodb/latest/APIReference/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
