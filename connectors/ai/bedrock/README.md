# bedrock

Chat with any model on Amazon Bedrock (Claude, Nova, Llama, Mistral, ...), as llm/chat@1 with tools and structured output, and call a model with its own body.

| Node | What it does | Effects |
|---|---|---|
| `bedrock/chat@1` | Asks a model on Bedrock for the next message (Converse). A schema works on the models that support structured output. `{model, system?, messages, maxTokens?, temperature?, schema?, tools?, schemaName?, toolChoice?}` → `{text, json?, toolCalls?, stopReason, message, usage}` | none |
| `bedrock/invoke-model@1` | Calls a model with its own request body: embeddings, images, or whatever Converse does not cover. `{model, body}` → `{body}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Amazon Bedrock's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. `timeout`: no answer in 5 minutes; `quota_exceeded`: 402, out of balance.

## Connection

`bedrock`, provider `bedrock`:

- `region`: The AWS region: us-east-1.
- `apiKey`: A Bedrock API key (secret). Give it, or the two access key fields.
- `accessKeyId`: An IAM access key's id, allowed bedrock:InvokeModel.
- `secretAccessKey`: Its secret (secret).
- `sessionToken`: For temporary credentials (secret).
- `apiBase`: Optional. Default https://bedrock-runtime.<region>.amazonaws.com; the tests point it at the fake.

```bash
blokctl connection add bedrock --name bedrock --field region=<region>
```

With `apiKey` the request goes with it as a Bearer token; with an IAM access key it is signed (Signature Version 4, `node:crypto`
only, no SDK). The model is an id, an inference profile (`us.anthropic.claude-...`) or an ARN, and the account must have access to it.

## The llm/chat@1 shape

`chat` takes and answers what every `llm/chat@1` node does, so a workflow moves between providers by changing the node
id and the model: messages `{role, content}`, an assistant turn with `toolCalls`, a `{role: "tool", toolCallId, content}`
per call; `schema` for a JSON answer (`json`); `stopReason` `end_turn`, `tool_use`, `max_tokens` or `refusal`. Append the
answer's `message` to go on. A call changes nothing outside itself: a retry only spends tokens again.

## Steps

```json
{ "name": "chat", "node": "bedrock/chat@1", "inputs": { "model": "us.amazon.nova-lite-v1:0", "messages": [ { "role": "user", "content": "${request.body.question}" } ], "maxTokens": 400 }, "connect": { "bedrock": "bedrock" } }
```

```json
{ "name": "invokeModel", "node": "bedrock/invoke-model@1", "inputs": { "model": "amazon.titan-embed-text-v2:0", "body": { "inputText": "hi", "dimensions": 256 } }, "connect": { "bedrock": "bedrock" } }
```

## Word by word

On a route whose trigger has a `stream` (BLOK 3.0.0-beta.34), the reply goes out while the model writes it:

```json
{
  "name": "ask",
  "node": "bedrock/chat@1",
  "stream": { "data": { "text": "${chunk.text}" }, "event": "text" },
  "inputs": { "model": "${request.body.model}", "messages": [{ "role": "user", "content": "${request.body.question}" }] },
  "connect": { "bedrock": "bedrock" }
}
```

Each piece is `{ "text": ".." }`. The output is the same as without a stream, so the steps after it do not change. When
nobody listens (a queue, a step with no `stream`) the node makes the plain call. A tool call is only in the output. A
reply that breaks off midway is `upstream_unavailable`, never a short answer, and a caller that leaves stops the model.

The streamed call is `ConverseStream`: an IAM key also needs `bedrock:InvokeModelWithResponseStream`.

## Use it

`examples/bedrock-chat.json` is ejected as `workflows/v1/bedrock-chat/bedrock-chat.json`: `POST /bedrock/chat` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_Converse.html) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.2.0 (Plane CAT-90): `bedrock/chat@1` writes its reply in pieces on a route with a `stream`. Needs BLOK 3.0.0-beta.34.
- 0.1.0: first release.
