# google-chat

Post messages to Google Chat spaces and threads, and list spaces and messages, through the Chat API v1.

| Node | What it does | Effects |
|---|---|---|
| `google-chat/post-message@1` | Posts a message in a space, or in one of its threads. A repeated step posts once. `{channel, text, threadId?, cards?}` → `{id, provider, threadId}` | `chat.send` |
| `google-chat/list-spaces@1` | Lists the spaces the token can see. `{limit?, pageToken?}` → `{spaces, nextPageToken}` | none |
| `google-chat/list-messages@1` | Lists a space's messages, the newest first. `{channel, filter?, limit?, pageToken?}` → `{messages, nextPageToken}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in the Google Chat API's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. A 403 whose reason is a rate limit is `rate_limited`, a spent daily quota `quota_exceeded`.

## Connection

`google`, provider `google`:

- `accessToken`: A Google OAuth 2.0 access token with chat.messages (or chat.messages.create) and chat.spaces.readonly; a Chat app may use a service account with chat.bot (secret). BLOK renews it for a connected account.
- `apiBase`: Optional. Default https://chat.googleapis.com; the tests point it at the fake.

```bash
blokctl connection add google --name google --field accessToken=<accessToken>
```

## Writing twice

`post-message` sends a `requestId` made from `ctx.stepKey`: Google answers a repeated one with the message it already
posted, so a retried step never posts twice.

## Steps

```json
{ "name": "postMessage", "node": "google-chat/post-message@1", "inputs": { "channel": "spaces/A1", "text": "Deploy done", "threadId": "deploys" }, "connect": { "google": "google" } }
```

```json
{ "name": "listSpaces", "node": "google-chat/list-spaces@1", "inputs": {}, "connect": { "google": "google" } }
```

```json
{ "name": "listMessages", "node": "google-chat/list-messages@1", "inputs": { "channel": "A1" }, "connect": { "google": "google" } }
```

## Use it

`examples/google-chat-post-message.json` is ejected as `workflows/v1/google-chat-post-message/google-chat-post-message.json`: `POST /google-chat/post-message` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.google.com/workspace/chat/api/reference/rest) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add google --name google-app --field clientId=... --field clientSecret=...
blokctl connection connect google --connector google-chat
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Turn on this API in the Google Cloud project of the client. While the project's consent
screen is in Testing, Google ends the sign-in after seven days: publish it, or keep it Internal to your Workspace.

## Changelog

- 0.1.2: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.1.0: first release.
