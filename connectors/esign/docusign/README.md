# docusign

Sends documents for electronic signature with DocuSign (eSignature REST API v2.1) and reads an envelope's status.
`send` and `status` implement the `esign/send@1` and `esign/status@1` family interfaces, as do `clicksign` and
`zapsign`: a workflow can swap one for another.

| Node | What it does | Effects |
|---|---|---|
| `docusign/send@1` | `POST /restapi/v2.1/accounts/{accountId}/envelopes` with `status: "sent"` (one call): `{document: {filename, contentBase64}, signers: [{name, email, phone?}], name?, message?, expireAfterDays?}` → `{envelopeId, status: "sent", providerStatus: "sent"}` | `docusign.send` |
| `docusign/status@1` | `GET .../envelopes/{envelopeId}`: `{envelopeId}` → `{envelopeId, status, providerStatus, statusChangedAt?, completedAt?, voidedReason?}` | `docusign.read` |

`send` puts the file in `documents[0].documentBase64` (its `fileExtension` from the filename), each signer as a
`recipients.signers` entry in routing order 1 (all sign in parallel, notified by email), `name` as the
`emailSubject` (up to 100 characters; default `Please sign: <filename>`), `message` as the `emailBlurb`, and
`expireAfterDays` as the envelope's expiration. No signature tabs are placed: each signer signs free-form wherever
they choose, which DocuSign allows; an app that needs fixed signature places sends a document with anchor text and
adds tabs in a later version. `phone` is accepted for the interface and not used by DocuSign in v0.1. There is no
`signUrl`: embedded signing needs a `clientUserId` and a recipient view, out of scope for v0.1.

The document is `contentBase64` (with its `filename`), up to about 5 MB. The interface also allows `{storageKey}`,
but the core has no reader for it yet, so v0.1 declares only `contentBase64`.

## Status

Every esign node answers the same `status` set: `draft | sent | signed | declined | canceled | expired`, with the
provider's own word in `providerStatus`. DocuSign's envelope statuses map as `created` → `draft`; `sent`,
`delivered`, `correct` → `sent`; `completed` (and `signed`) → `signed`; `declined` → `declined`; `voided` → `expired`
when its `voidedReason` says it expired, else `canceled`; `deleted` → `canceled`; `timedout` → `expired`. Any status
DocuSign adds later reads as `sent`, with its word in `providerStatus`.

## Errors

In DocuSign's words with its `errorCode`, never with the token: `invalid_input` (refused before calling: no signers,
a filename without extension; or DocuSign's 400, e.g. `INVALID_EMAIL_ADDRESS_FOR_RECIPIENT`), `unauthorized` (401:
the token expired or was revoked; refresh it), `forbidden` (403, `USER_DOES_NOT_BELONG_TO_SPECIFIED_ACCOUNT`,
`ACCOUNT_LACKS_PERMISSIONS`, `USER_LACKS_PERMISSIONS`), `not_found` (404, or `ENVELOPE_DOES_NOT_EXIST` which DocuSign
answers with 400), `rate_limited` (429, `HOURLY_APIINVOCATION_LIMIT_EXCEEDED`, `BURST_APIINVOCATION_LIMIT_EXCEEDED`;
with `Retry-After`), `upstream_unavailable` (5xx, a dropped connection, nothing listening), `timeout` (15 s).

## Sending twice

DocuSign takes no idempotency key for a new envelope. `send` puts `ctx.stepKey` in a hidden text custom field,
`blokStepKey`. When a step has started before (`ctx.stepStarts > 1`), it first lists the account's envelopes of the
last 30 days with that field (`GET .../envelopes?from_date=..&custom_field=blokStepKey=<stepKey>`): one found is
answered as it is, nothing sent twice; none found, it sends. So `rate_limited`, `upstream_unavailable` and `timeout`
are `retryable`. DocuSign's envelope search can lag a new envelope by a few seconds; a retry sooner than that could
send a second envelope.

## Connection

`docusign`, provider `docusign`:

- `accessToken`: an OAuth access token with the `signature` scope. As in `google-drive`, getting and refreshing it
  (JWT grant with a consented integration key, or authorization code) is the app's job in v0.1; it refreshes on
  `unauthorized`.
- `accountId`: the API account id (GUID).
- `apiBase`: the account's base URI, as the `userinfo` endpoint gives it (`https://na3.docusign.net`,
  `https://eu.docusign.net`, ...). Default `https://demo.docusign.net`, the developer sandbox: production must set it.

```bash
blokctl connection add docusign --name docusign --field accessToken=<token> --field accountId=<guid> --field apiBase=https://na3.docusign.net
```

## Shared code

The nodes share `nodes/v1/docusign/lib/client.ts` (the HTTP call, its timeout and the error mapping), a module with
`module.json` id `docusign/lib@1` that each contract lists in `"uses": {"modules": [..]}`, so `blokctl check` sees
no import leaving a node's folder and `blokctl node add` brings the module along.

## Use it

`examples/docusign-contract.json` is ejected as `workflows/v1/docusign-contract/docusign-contract.json`: `POST
/contracts/docusign` for a signed-in caller sends a document; rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is the envelopes resource (create, list by `custom_field` and `from_date`, read) on
`kit/fake-http.ts`: a wrong token answers 401 `AUTHORIZATION_INVALID_TOKEN`, another account 400
`USER_DOES_NOT_BELONG_TO_SPECIFIED_ACCOUNT`, an invalid signer email 400 `INVALID_EMAIL_ADDRESS_FOR_RECIPIENT`, an
unknown envelope 400 `ENVELOPE_DOES_NOT_EXIST`. A test changes a stored envelope to see each status mapped, and
scripts 404, 429, the hourly limit, 5xx, a dropped connection and a server that never answers.

Each node also carries `<name>.test.json` (the cases `blokctl test` runs in an app): input refused before calling, and
`apiBase` at `127.0.0.1:1` answering `upstream_unavailable`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, token and account id
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "send",
    "node": "docusign/send@1",
    "inputs": {
      "document": {
        "filename": "${request.body.filename}",
        "contentBase64": "${request.body.contentBase64}"
      },
      "signers": "${request.body.signers}",
      "name": "${request.body.name}",
      "message": "${request.body.message}"
    },
    "connect": {
      "docusign": "docusign"
    }
  }
]
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add docusign --name docusign-app --field clientId=... --field clientSecret=...
blokctl connection connect docusign --connector docusign
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. With more than one DocuSign account, BLOK shows a page to pick one, and its
`accountId` and `apiBase` go with the token (BLOK 3.0.0-beta.42 on). For the developer
sandbox give the client connection a `host` field, `account-d.docusign.com`.

## Changelog

- 0.2.0 (Plane CAT-112): the person picks the account when they sign in, and nobody types its `accountId` or `apiBase`.
- 0.1.3: `blokctl connection connect` signs in and renews the token (Plane CAT-105).
### 0.1.0 - 2026-12-20

- First release: `docusign/send@1` (one call, implements `esign/send@1`; a restarted step finds its envelope by a hidden custom field) and `docusign/status@1` (implements `esign/status@1`).
