# box

Upload, download, list and search files in Box, and share them by link.

| Node | What it does | Effects |
|---|---|---|
| `box/upload-file@1` | Uploads a new file of at most 5 MB to a folder. `{folderId, name, contentBase64}` → `{file}` | `box.write` |
| `box/download-file@1` | Reads a file of at most 5 MB. `{id}` → `{contentBase64, bytes}` | none |
| `box/list-folder@1` | Lists what a folder holds, a page at a time. `{folderId, limit?, marker?}` → `{items, next}` | none |
| `box/search@1` | Searches files and folders by name and content. `{query, extensions?, folderId?, limit?, offset?}` → `{items, total}` | none |
| `box/share-file@1` | Gives a file a shared link, or answers the one it has with the new access. `{id, access}` → `{url, downloadUrl}` | `box.share` |
| `box/verify-webhook@1` | Checks a webhook's Box signatures and answers its event, parsed. One of the two signatures is enough, so a key can be changed without losing events. `{signature, timestamp, secondary?, body}` → `{trigger, source, event}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Box's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`box`, provider `box`:

- `accessToken`: An OAuth 2.0 access token (secret). It lasts an hour; BLOK renews it for a connected account.
- `apiBase`: Optional. Default https://api.box.com; the tests point it at the fake.

```bash
blokctl connection add box --name box --field accessToken=<accessToken>
```

A folder is known by its id; the account's root is `0`. A name that is taken in the folder is `conflict`, so repeating an upload never makes a
second file.

## Steps

```json
{ "name": "uploadFile", "node": "box/upload-file@1", "inputs": { "folderId": "0", "name": "a.txt", "contentBase64": "b2k=" }, "connect": { "box": "box" } }
```

```json
{ "name": "downloadFile", "node": "box/download-file@1", "inputs": { "id": "f1" }, "connect": { "box": "box" } }
```

```json
{ "name": "listFolder", "node": "box/list-folder@1", "inputs": { "folderId": "0" }, "connect": { "box": "box" } }
```

```json
{ "name": "search", "node": "box/search@1", "inputs": { "query": "report", "extensions": [ "pdf", "docx" ] }, "connect": { "box": "box" } }
```

```json
{ "name": "shareFile", "node": "box/share-file@1", "inputs": { "id": "f1", "access": "company" }, "connect": { "box": "box" } }
```

## Use it

`examples/box-list-folder.json` is ejected as `workflows/v1/box-list-folder/box-list-folder.json`: `POST /box/list-folder` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.box.com/reference/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## More steps

Connection fields added in this version:

- `webhookSecret`: Optional. A webhook signature key of the app, primary or secondary (secret), for verify-webhook.

```json
{ "name": "verifyWebhook", "node": "box/verify-webhook@1", "inputs": { "signature": "${request.headers.box-signature-primary}", "timestamp": "${request.headers.box-delivery-timestamp}", "secondary": "${request.headers.box-signature-secondary}", "body": "${request.rawBody}" }, "connect": { "box": "box" } }
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add box --name box-app --field clientId=... --field clientSecret=...
blokctl connection connect box --connector box
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Tick the same scopes in the app's Configuration tab. `webhookSecret` stays in an ordinary
connection with the account's name.

## Changelog

- 0.2.1: `blokctl connection connect` signs in and renews the token (Plane CAT-105).
- 0.2.0: `box/verify-webhook@1`.
- 0.1.0: first release.
