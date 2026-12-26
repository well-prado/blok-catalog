# firebase

Reads and writes Cloud Firestore documents and sends push notifications with Firebase Cloud Messaging, over Google's
REST APIs with plain HTTP (no SDK).

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `firebase/firestore-get@1` | Firestore REST v1 `documents.get` on the `(default)` database: `{path}` → `{path, data, createTime, updateTime}`, the fields as plain JSON | `not_found` (no such document), `invalid_input`, `unauthorized` (a wrong or expired token), `forbidden` (a project the token cannot reach), `provider_rejected` (another 4xx), `rate_limited` (429), `upstream_unavailable` (no answer, a dropped connection, a 5xx) | none |
| `firebase/firestore-set@1` | `documents.patch`, creating the document when missing: `{path, data, merge?}` → `{path, createTime, updateTime}`. Without `merge` the document becomes `data`; with it, an `updateMask` names every leaf of `data`, so only those fields change, nested maps included | `invalid_input` (an empty merge, a value Firestore refuses such as an array inside an array), `unauthorized`, `forbidden`, `not_found`, `conflict` (409 `ABORTED`, 412 `FAILED_PRECONDITION`), `provider_rejected`, `rate_limited`, `upstream_unavailable` | `firebase.firestore.write` |
| `firebase/fcm-send@1` (implements `push/send@1`) | FCM HTTP v1 `messages:send` to one device `token`, a `topic`, or `tokens` (one request each): `{token \| topic \| tokens, notification?: {title, body, image}, title?, body?, badge?, data?, android?, apns?, webpush?, fcmOptions?}` → `{status: "sent", messageId?, sent, failed: [{token, reason, detail?}]}` | `invalid_input` (no target or two, a non-string `data` value, FCM's `INVALID_ARGUMENT`), `unauthorized`, `forbidden` (`SENDER_ID_MISMATCH`), `not_found` (`UNREGISTERED` with `token`: the token is gone, so the app should forget it), `provider_rejected`, `rate_limited` (`QUOTA_EXCEEDED`), `upstream_unavailable` | `firebase.fcm.send` |

Errors are the catalog's common codes (STANDARD.md), the message in Google's words (`STATUS: message (FCM errorCode)`).
`fcm-send` with `tokens` puts each token FCM refuses (400 or 404: `UNREGISTERED`, `INVALID_ARGUMENT`) in `failed` with
FCM's `errorCode` and its message (`detail`), and goes on; any other failure (a wrong access token, 429, a 5xx) stops the batch, the message
saying how many went out before. The error's details hold FCM's answer: `status`, `error`, `code` and `message`. `title`, `body` and `badge` are the `push/send@1` fields: `title`/`body` fill
`notification` (its own fields win), `badge` sets the APNs badge and Android's `notification_count`.
`android`, `apns`, `webpush` and `fcmOptions` are FCM's own `AndroidConfig`, `ApnsConfig`, `WebpushConfig` and
`FcmOptions`, passed as they are; what they say wins over `badge`.

`path` is a document path, an even number of segments (`users/ada`, `users/ada/orders/42`); each segment is
URL-encoded. Values map both ways: whole numbers up to 2^53 are integers (an int64 past that reads back as a string,
and a bigger number is written as a double), other numbers doubles; timestamps, references and bytes (base64) read
as strings and are written back as strings; a geo point reads as `{latitude, longitude}`. A document's fields are the
app's own, so `data` is the one part of an output whose shape the contract leaves open. Named databases (other than
`(default)`) are not covered.

## Connection

`firebase`, provider `firebase`:

- `projectId`: the Firebase (Google Cloud) project id.
- `serviceAccountJson`: the service account's JSON key file, as one string. The nodes sign a JWT with it, trade it at
  Google for an access token with the `datastore` and `firebase.messaging` scopes, and keep that token for up to 30
  minutes; `projectId` may then be left out, since the file names it. `tokenUri` overrides the file's `token_uri`.
- `accessToken`: instead of the key file, an OAuth 2 access token with the
  `https://www.googleapis.com/auth/datastore` and `https://www.googleapis.com/auth/firebase.messaging` scopes (or
  `cloud-platform`), which the app obtains and refreshes before it expires (about an hour).
  Both travel only to Google and never appear in an error.
- `apiBase` (optional): one base URL for both Firestore and FCM, the fake in tests. The Firestore emulator speaks the
  same REST paths, so it works there for the Firestore nodes (FCM has no emulator). Default
  `https://firestore.googleapis.com` and `https://fcm.googleapis.com`.

```bash
blokctl connection add firebase --name firebase --field serviceAccountJson="$(cat service-account.json)"
```

## Writing twice

- **firestore-set** is idempotent by nature: setting a path to the same data again leaves the same document, so it
  writes on every start of its step. Firestore takes no idempotency key and needs none here.
- **fcm-send**: FCM takes no idempotency key and has no way to read whether a message went out. So the node sends
  only when `ctx.stepStarts` is 1. A step that has started before (a crash or a timeout after it began) sends nothing
  and answers `{"status": "maybe_sent"}`: the workflow decides whether a possible duplicate is worth a second send.
  `upstream_unavailable` also says the message may have been sent; its retry finds `stepStarts` above 1 and answers
  `maybe_sent` (`sent: 0, failed: []`), never a second send.

## Steps

```json
{ "name": "profile", "node": "firebase/firestore-get@1", "inputs": { "path": "users/${auth.subject}" }, "connect": { "firebase": "firebase" } }
```

```json
{ "name": "save", "node": "firebase/firestore-set@1", "inputs": { "path": "users/${auth.subject}", "data": { "name": "${request.body.name}" }, "merge": true }, "connect": { "firebase": "firebase" } }
```

```json
{ "name": "push", "node": "firebase/fcm-send@1", "inputs": { "tokens": "${devices.tokens}", "title": "Order shipped", "body": "It is on its way", "badge": 1 }, "connect": { "firebase": "firebase" } }
```

## Use it

`examples/firebase-notify-topic.json` is ejected as `workflows/v1/firebase-notify-topic/firebase-notify-topic.json`:
`POST /notify/topic` for a signed-in caller, rate limited, every error code given a status. It passes `blokctl check`,
and all three nodes ran end to end on `blokctl dev` against the fake.

## Fake and tests

`fake/server.ts` is a Firebase project on `kit/fake-http.ts`, Firestore and FCM under one URL, with Google's error
shape `{error: {code, message, status, details}}`. A wrong token answers 401 `UNAUTHENTICATED`, another project 403
`PERMISSION_DENIED`, a missing document 404 `NOT_FOUND`; a patch applies `updateMask.fieldPaths` (backtick-quoted
segments included) and refuses an invalid value or an array inside an array with 400 `INVALID_ARGUMENT`; FCM refuses
a message with no target or two, and a non-string data value, and answers 404 `UNREGISTERED` for token
`unregistered-device-token`. A test scripts 429, 5xx or a dropped connection.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, project and token, to bind as apiBase, projectId and accessToken
```

## Changelog

- 0.3.0: a connection may hold `serviceAccountJson` instead of `accessToken`; `fcm-send` takes `android`, `apns`,
  `webpush` and `fcmOptions` (Plane CAT-94).
- 0.2.0: catalog standard v1. Common error codes: `firebase_refused` is now `invalid_input`, `unauthorized`,
  `forbidden`, `conflict` or `provider_rejected` by Google's HTTP status; `firebase_not_found` is `not_found`;
  `firebase_rate_limited` is `rate_limited`; `firebase_unreachable` is `upstream_unavailable`. `fcm-send` implements
  `push/send@1`: it also takes `tokens`, `title`, `body` and `badge`, and answers `sent` and `failed`; a non-string
  `data` value is refused before anything is sent. A `<node>.test.json` beside each contract.
- 0.1.0: first release.
