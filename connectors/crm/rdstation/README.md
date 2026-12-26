# rdstation

Records lead conversions and upserts contacts by e-mail in RD Station Marketing (`api.rd.services`).

| Node | What it does | Effects |
|---|---|---|
| `rdstation/conversion@1` | `POST /platform/conversions?api_key=…` with `event_type: "CONVERSION"`: `{conversionIdentifier, email, name?, jobTitle?, phone?, mobilePhone?, companyName?, city?, state?, country?, tags?, trafficSource?, customFields?, legalBases?}` → `{status: "sent" \| "maybe_sent", eventUuid?}` | `rdstation.write` |
| `rdstation/upsert-contact@1` | `PATCH /platform/contacts/email:{email}` with `Authorization: Bearer`: `{email, name?, jobTitle?, bio?, website?, phone?, mobilePhone?, city?, state?, country?, tags?, customFields?}` → `{uuid, email, name, tags}` | `rdstation.write` |

`customFields` keys are RD's API identifiers (`cf_plan`); the node refuses any other key before sending.
`legalBases` carries the LGPD basis for communications (`{category: "communications", type: "consent", status: "granted"}`).

Errors, the catalog's common codes: `invalid_input` (an input the node refuses before sending, or RD's 400/422, in
RD's words: `field: ERROR_TYPE: message`), `unauthorized` (401: a wrong key or an expired token), `forbidden` (403),
`conflict` (409, upsert-contact: the e-mail belongs to another contact), `provider_rejected` (any other 4xx),
`rate_limited` (429, with `Retry-After`), `upstream_unavailable` (a 5xx, a refused or dropped connection), `timeout`
(no answer in 15 s).

## Connection

`rdstation`, provider `rdstation`. One connection holds both credentials; each node needs only its own:

- `apiKey`: the account's public API key (Account > Integrations > API key), for `conversion`. It travels only in
  the `api_key` query parameter, and no error message carries the URL.
- `accessToken`: an OAuth access token of an RD App, for `upsert-contact`. It lasts 24 hours; BLOK renews
  it for a connected account. An expired one answers `unauthorized`.
- `apiBase` (optional): default `https://api.rd.services`. The tests point it at the fake.

```bash
blokctl connection add rdstation --name rdstation --field apiKey=<public api key> --field accessToken=<oauth token>
```

## Writing twice

- `conversion`: RD takes no idempotency key and a second event is a second conversion. The node sends only when
  `ctx.stepStarts` is 1 (or outside a run); a step that has started before answers `{"status": "maybe_sent"}` and
  sends nothing. A `timeout` also means the event may have been recorded.
- `upsert-contact`: the same PATCH twice leaves the same contact, so a retried step is safe and `timeout` is
  retryable.

## Use it

`examples/rdstation-signup.json` is ejected as `workflows/v1/rdstation-signup/rdstation-signup.json`: `POST
/crm/rdstation/signup` for a signed-in caller, rate limited, every error code given a status; it records the
conversion and tags the contact.

## Fake and tests

`fake/server.ts` is RD's conversions event and contact upsert on `kit/fake-http.ts`, with RD's `{errors: …}` shapes:
a wrong key or token answers 401, an unknown `cf_` field 400 naming it; a test scripts 403, 409, 429, 5xx or a
dropped connection. Each node also carries `<name>.test.json` for `blokctl test` (cases that need no network).

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, key and token
```

## Example steps

One step per node, as the `examples/` workflows use them:

```json
[
  {
    "name": "convert",
    "node": "rdstation/conversion@1",
    "inputs": {
      "conversionIdentifier": "newsletter-signup",
      "email": "${request.body.email}",
      "name": "${request.body.name}",
      "legalBases": [
        {
          "category": "communications",
          "type": "consent",
          "status": "granted"
        }
      ]
    },
    "connect": {
      "rdstation": "rdstation"
    }
  },
  {
    "name": "contact",
    "node": "rdstation/upsert-contact@1",
    "inputs": {
      "email": "${request.body.email}",
      "tags": [
        "newsletter"
      ]
    },
    "connect": {
      "rdstation": "rdstation"
    }
  }
]
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add rdstation --name rdstation-app --field clientId=... --field clientSecret=...
blokctl connection connect rdstation --connector rdstation
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. RD Station Marketing has no scopes. `apiKey`, for `conversion`, stays in an ordinary
connection with the account's name.

## Changelog

- 0.1.4: `blokctl connection connect` signs in and renews the token (Plane CAT-105).
### 0.1.0 - 2026-12-20

- First release: `rdstation/conversion@1` and `rdstation/upsert-contact@1` (CAT-21).
