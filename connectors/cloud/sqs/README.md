# sqs

Send, receive and delete messages on Amazon SQS queues, FIFO ones included.

| Node | What it does | Effects |
|---|---|---|
| `sqs/send-message@1` | Puts a message on a queue. `{queueUrl, body, delaySeconds?, groupId?, deduplicationId?}` → `{status, id?}` | `sqs.send` |
| `sqs/receive-messages@1` | Takes messages off a queue for a while: each comes back unless delete-message says it was handled. `{queueUrl, limit?, waitSeconds?, visibilitySeconds?}` → `{messages}` | `sqs.receive` |
| `sqs/delete-message@1` | Says a received message was handled: it leaves the queue. `{queueUrl, receiptHandle}` → `{deleted}` | `sqs.delete` |

Errors are the catalog's common codes (STANDARD.md), the message in Amazon SQS's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. AWS answers most refusals with HTTP 400 and a type: the type picks the common code.

## Connection

`sqs`, provider `aws`:

- `region`: The AWS region, e.g. us-east-1 or sa-east-1.
- `accessKeyId`: An IAM access key id allowed sqs:SendMessage, sqs:ReceiveMessage and sqs:DeleteMessage.
- `secretAccessKey`: Its secret access key (secret).
- `sessionToken`: Optional. The session token of temporary credentials (secret).
- `apiBase`: Optional. Default https://sqs.<region>.amazonaws.com; the tests point it at the fake.

```bash
blokctl connection add aws --name sqs --field region=<region> --field accessKeyId=<accessKeyId> --field secretAccessKey=<secretAccessKey>
```

On a FIFO queue the deduplication id is the step's key unless you give one, so a retried step adds no second message (SQS remembers the
id for 5 minutes). A standard queue has no such id: there the message goes out only on the step's first start, and a later one answers
`maybe_sent`.

In BLOK, a queue between your own workflows needs no SQS: `queue/enqueue@1` runs on the project's database.

Every request is signed with AWS Signature Version 4 by `lib/sigv4.ts`: `node:crypto` only, no SDK.

## Steps

```json
{ "name": "sendMessage", "node": "sqs/send-message@1", "inputs": { "queueUrl": "https://sqs.us-east-1.amazonaws.com/1/orders", "body": "{}" }, "connect": { "sqs": "sqs" } }
```

```json
{ "name": "receiveMessages", "node": "sqs/receive-messages@1", "inputs": { "queueUrl": "https://sqs.us-east-1.amazonaws.com/1/orders", "limit": 1 }, "connect": { "sqs": "sqs" } }
```

```json
{ "name": "deleteMessage", "node": "sqs/delete-message@1", "inputs": { "queueUrl": "https://sqs.us-east-1.amazonaws.com/1/orders", "receiptHandle": "h1" }, "connect": { "sqs": "sqs" } }
```

## Use it

`examples/sqs-send-message.json` is ejected as `workflows/v1/sqs-send-message/sqs-send-message.json`: `POST /sqs/send-message` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/APIReference/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
