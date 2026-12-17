# firebase

Reads and writes Cloud Firestore documents and sends push notifications with Firebase Cloud Messaging, over Google's
REST APIs with plain HTTP (no SDK).

| Node | What it does | Errors | Effects |
|---|---|---|---|
| `firebase/firestore-get@1` | Firestore REST v1 `documents.get` on the `(default)` database: `{path}` → `{path, data, createTime, updateTime}`, the fields as plain JSON | `firebase_not_found` (no such document), `firebase_refused` (4xx: a wrong token, a project the token cannot reach), `firebase_rate_limited` (429), `firebase_unreachable` (no answer, a dropped connection, a 5xx) | none |
| `firebase/firestore-set@1` | `documents.patch`, creating the document when missing: `{path, data, merge?}` → `{path, createTime, updateTime}`. Without `merge` the document becomes `data`; with it, an `updateMask` names every leaf of `data`, so only those fields change, nested maps included | `firebase_refused` (an empty merge, a value Firestore refuses such as an array inside an array, a wrong token), `firebase_rate_limited`, `firebase_unreachable` | `firebase.firestore.write` |
| `firebase/fcm-send@1` | FCM HTTP v1 `messages:send` to one device `token` or a `topic`: `{token \| topic, notification?: {title, body, image}, data?}` → `{status: "sent", messageId}` | `firebase_not_found` (`UNREGISTERED`: the token is gone, so the app should forget it), `firebase_refused` (neither or both of token and topic, a non-string `data` value, a wrong token), `firebase_rate_limited` (`QUOTA_EXCEEDED`), `firebase_unreachable` | `firebase.fcm.send` |

`path` is a document path, an even number of segments (`users/ada`, `users/ada/orders/42`); each segment is
URL-encoded. Values map both ways: whole numbers up to 2^53 are integers (an int64 past that reads back as a string,
and a bigger number is written as a double), other numbers doubles; timestamps, references and bytes (base64) read
as strings and are written back as strings; a geo point reads as `{latitude, longitude}`. A document's fields are the
app's own, so `data` is the one part of an output whose shape the contract leaves open. Named databases (other than
`(default)`) are not covered.

## Connection

`firebase`, provider `firebase`:

- `projectId`: the Firebase (Google Cloud) project id.
- `accessToken`: an OAuth 2 access token with the `https://www.googleapis.com/auth/datastore` and
  `https://www.googleapis.com/auth/firebase.messaging` scopes (or `cloud-platform`). It travels only in the
  `Authorization: Bearer` header and never appears in an error. **Minting it is out of scope**: the app obtains it
  (from a service account, workload identity, or `gcloud auth print-access-token`) and refreshes it before it expires
  (about an hour), then rebinds the connection.
- `apiBase` (optional): one base URL for both Firestore and FCM, the fake in tests. The Firestore emulator speaks the
  same REST paths, so it works there for the Firestore nodes (FCM has no emulator). Default
  `https://firestore.googleapis.com` and `https://fcm.googleapis.com`.

```bash
blokctl connection add firebase --name firebase --field projectId=<project id> --field accessToken=<access token>
```

## Writing twice

- **firestore-set** is idempotent by nature: setting a path to the same data again leaves the same document, so it
  writes on every start of its step. Firestore takes no idempotency key and needs none here.
- **fcm-send**: FCM takes no idempotency key and has no way to read whether a message went out. So the node sends
  only when `ctx.stepStarts` is 1. A step that has started before (a crash or a timeout after it began) sends nothing
  and answers `{"status": "maybe_sent"}`: the workflow decides whether a possible duplicate is worth a second send.
  `firebase_unreachable` also says the message may have been sent.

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
