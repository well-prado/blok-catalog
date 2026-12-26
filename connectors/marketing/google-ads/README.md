# google-ads

Reports sales to Google Ads from the server as offline click conversions
(`customers/{customerId}:uploadClickConversions`; error codes from Google's
[conversion troubleshooting](https://developers.google.com/google-ads/api/docs/conversions/troubleshooting)),
so an ad blocker cannot drop them the way it drops the gtag conversion tag.

| Node | Implements | What it does | Errors | Effects |
|---|---|---|---|---|
| `google-ads/upload-conversion@1` | `conversion/send@1` | REST upload of one click conversion, `partialFailure: true`: `{event, eventId, valueCents?, currency?, eventTime?, user?, click{gclid \| gbraid \| wbraid}, conversionAction?, validateOnly?}` → `{accepted, provider: "google-ads", status: sent \| duplicate \| validated \| maybe_sent, conversionAction, conversionDateTime, jobId}` | `invalid_input`, `unauthorized`, `forbidden`, `not_found`, `provider_rejected`, `quota_exceeded`, `rate_limited`, `upstream_unavailable`, `timeout` | `google-ads.conversion` |

## Read this first: Google closed this upload to new adopters

Since 2026-06-15 the Google Ads API accepts offline click conversion imports only from developer tokens that already
used them (between December 2025 and May 2026) or are allowlisted; any other token gets
`CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE`, answered here as `forbidden`. Google's replacement for new integrations
is the Data Manager API ([announcement](https://developers.google.com/ads/blog/posts/2026/05/changes-to-offline-click-conversion)),
which this connector does not cover yet. Use this node for an account that already imports click conversions.

## What it sends

- One of `click.gclid`, `click.gbraid`, `click.wbraid` (in that order; one is required). `fbclid`/`ttclid` are
  ignored. `event` is not sent: Google counts the conversion under `conversionAction` (the input's, else the
  connection's), an action of type upload clicks.
- `conversionDateTime` from `eventTime` (Unix seconds; default now) as `yyyy-mm-dd hh:mm:ss+00:00`;
  `conversionValue` = `valueCents / 100`, `currencyCode` = `currency`; `orderId` = `eventId`.
- `userIdentifiers` (enhanced conversions): `hashedEmail` / `hashedPhoneNumber` from `user.emailHash` /
  `user.phoneHash`, or from `user.email` / `user.phone` normalised and hashed here (email lowercased, spaces removed,
  dots before `@` dropped for gmail.com/googlemail.com; phone E.164 with `+`). They need the customer data terms
  accepted in the account. `ip` and `userAgent` are not sent.
- `validateOnly: true`: Google checks the upload and records nothing (`status: "validated"`).
- Headers: `Authorization: Bearer`, `developer-token`, `login-customer-id` when the connection has one.
- Optional fields also take `null` (an absent `${request.body.x}`), read as not given.

## Sending twice

Google refuses a second upload of the same click, `conversionDateTime` and action with
`CLICK_CONVERSION_ALREADY_EXISTS`; the node answers it as `{accepted: true, status: "duplicate"}`. So with
`eventTime` set (the time of the sale, from your database), sending twice is safe and `timeout` is retryable. Without
`eventTime` the time is "now" and differs on a resend, so a step that has started before (`ctx.stepStarts` > 1)
sends nothing and answers `{accepted: false, status: "maybe_sent"}`. Pass `eventTime`.

## Errors

A missing `developerToken`, `customerId`, or both `accessToken` and the refresh trio is `unauthorized` before any
request; no conversion action or no click id is `invalid_input`. With `partialFailure`, a refused conversion answers
HTTP 200 and its error is read from `partialFailureError`: `CLICK_CONVERSION_ALREADY_EXISTS` → duplicate (accepted);
`CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE`, `CUSTOMER_NOT_ACCEPTED_CUSTOMER_DATA_TERMS`,
`CUSTOMER_NOT_ENABLED_ENHANCED_CONVERSIONS_FOR_LEADS` → `forbidden`; `NO_CONVERSION_ACTION_FOUND` → `not_found`;
`UNPARSEABLE_GCLID`, `INVALID_USER_IDENTIFIER`, `CONVERSION_PRECEDES_EVENT` and other malformed-input codes →
`invalid_input`; any other `conversionUploadError` (`CLICK_NOT_FOUND`, `EXPIRED_EVENT`, `EVENT_NOT_FOUND`,
`TOO_RECENT_CONVERSION_ACTION`, `INVALID_CUSTOMER_FOR_CLICK`, …) → `provider_rejected`, with Google's code in the
message. A request error: 401 or `authenticationError` → `unauthorized`; 403 or `authorizationError` → `forbidden`;
404 → `not_found`; 429 with `quotaError: RESOURCE_EXHAUSTED` (the daily operations quota) → `quota_exceeded`, else
429 → `rate_limited`; 5xx, a dropped connection, nothing listening → `upstream_unavailable`; no answer in
`timeoutMs` → `timeout`. The token endpoint: `invalid_grant`/`invalid_client` → `unauthorized`, 5xx →
`upstream_unavailable`. Messages never carry a token or secret.

## Connection

`googleAds`, provider `google-ads`: `developerToken` (secret), `customerId`, optional `loginCustomerId`,
`conversionAction`, and either `accessToken` or `clientId` + `clientSecret` + `refreshToken` (secrets). Access tokens
from the refresh token are cached per worker until a minute before they expire and dropped on a 401. Optional
`apiVersion` (default `v26`), `timeoutMs`, `apiBase` (default `https://googleads.googleapis.com`; when set, the
token endpoint is `<apiBase>/token` too, which is how the tests point both at the fake).

```bash
blokctl connection add google-ads --name googleAds --field developerToken=<token> --field customerId=123-456-7890 \
  --field conversionAction=customers/1234567890/conversionActions/555 \
  --field clientId=<id> --field clientSecret=<secret> --field refreshToken=<refresh token>
```

## Use it

`examples/google-ads-conversion.json` is ejected as `workflows/v1/google-ads-conversion/google-ads-conversion.json`:
`POST /conversions/google-ads` for a signed-in caller, rate limited, every error code given a status.

## Fake and tests

`fake/server.ts` is `uploadClickConversions` and the OAuth token endpoint: a wrong bearer or developer token answers
401, another customer 403, `gclid-bad` `UNPARSEABLE_GCLID`, `gclid-unknown` `CLICK_NOT_FOUND`, an unknown action
`NO_CONVERSION_ACTION_FOUND`, and a second upload of the same click/time/action `CLICK_CONVERSION_ALREADY_EXISTS`
(as Google does); customer `7777777777` answers after 1 s. A test scripts the allowlist refusal, quotas, 5xx and
dropped connections. The fake does not check click age, lookback windows or the customer data terms.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and fake credentials
```

## Example step

From `examples/google-ads-conversion.json`:

```json
{
  "name": "ads",
  "node": "google-ads/upload-conversion@1",
  "inputs": {
    "event": "purchase",
    "eventId": "${request.body.orderId}",
    "valueCents": "${request.body.valueCents}",
    "currency": "${request.body.currency}",
    "eventTime": "${request.body.paidAt}",
    "user": {
      "email": "${request.body.email}"
    },
    "click": {
      "gclid": "${request.body.gclid}"
    }
  },
  "connect": {
    "googleAds": "googleAds"
  }
}
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add google-ads --name google-ads-app --field clientId=... --field clientSecret=...
blokctl connection connect googleAds --connector google-ads
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Turn on this API in the Google Cloud project of the client. While the project's consent
screen is in Testing, Google ends the sign-in after seven days: publish it, or keep it Internal to your Workspace.
`developerToken`, `customerId` and `conversionAction` stay in an ordinary connection with the account's name.

## Changelog

- 0.1.2: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.1.0 (2026-12-20): first version, with `google-ads/upload-conversion@1` (Plane CAT-18).
