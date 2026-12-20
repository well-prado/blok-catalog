# ad-conversions

Server-side conversions for your ads. Each confirmed sale is sent to every ad platform you turned on (Meta
Conversions API, Google Ads, GA4, TikTok), each from its own queue, with the same event id the browser pixel sent, so
each platform keeps one of the two; the buyer's e-mail and phone are normalized and hashed with SHA-256 before
anything is stored, queued or sent. No node code: `text/template@1`, `text/normalize@1`, `phone/parse@1`,
`crypto/hash@1`, `db/*`, `queue/enqueue@1`, `json/stringify@1`, and the four connectors' `conversion/send@1` nodes
(`meta-capi/send-event@1`, `google-ads/upload-conversion@1`, `ga4/send-event@1`, `tiktok/send-event@1`).

| Workflow | What it does |
|---|---|
| `POST /ad-conversions/sales` | A sale, signed as Standard Webhooks with `AD_EVENTS_SECRET` (401 otherwise), or called as a step (`"node": "workflows/ads/sale@1"`): `{eventId, event? ("purchase"), valueCents, currency? ("BRL"), eventTime, email?, phone?, ip?, userAgent?, eventSourceUrl?, gaClientId?, click?: {fbc, fbp, fbclid, gclid, gbraid, wbraid, ttclid, ttp}}`. Hashes, then in one transaction keeps the sale and queues one job per platform turned on; 202 `{received, eventId, recorded}` (`recorded: 0` for a sale it has) |
| queue `ad-meta` | `meta-capi/send-event@1`: `event_id` = eventId, `em`/`ph` hashes (Meta's phone form), `fbc`/`fbp`/`fbclid`, IP and user agent |
| queue `ad-google-ads` | `google-ads/upload-conversion@1` (queued only for a sale with a `gclid`, `gbraid` or `wbraid`): `orderId` = eventId, the sale's `eventTime`, enhanced-conversion hashes |
| queue `ad-ga4` | `ga4/send-event@1`: `transaction_id` = eventId, `client_id` from `gaClientId`, hashes as `user_data` |
| queue `ad-tiktok` | `tiktok/send-event@1`: `event_id` = eventId, hashes, `ttclid`, `_ttp` |
| `GET /ad-conversions/sales/:eventId` | For the back office (role `admin`): the sale (hashes only) and each platform's delivery: `queued`, `sent` (the platform's answer) or `failed` (the error) |

Turn a platform on with its connection and `BLOK_PUBLIC_ADS_META`, `BLOK_PUBLIC_ADS_GOOGLE`, `BLOK_PUBLIC_ADS_GA4`
or `BLOK_PUBLIC_ADS_TIKTOK` set to `on`; one left off gets no job and needs no connection.

How each sale reaches each platform once:

- **One sale.** Its primary key is the event id (`ON CONFLICT DO NOTHING`), and each platform's job id is
  `<queue>:<eventId>`, so a webhook delivered twice queues nothing more.
- **One event at the platform.** Meta and TikTok drop a second event with the same `event_name` + `event_id` (also
  against the pixel's), GA4 a second purchase with the same `transaction_id`, Google a second upload of the same
  click, time and action (answered `duplicate`): a retried send cannot count twice. That is why `eventTime` is
  required and must be the sale's own time (from your database), the same on every resend.
- **Each platform alone.** One queue per platform: a TikTok refusal or a Meta outage never holds back the others. A
  429 or an outage is retried with backoff (`serve --workers`); a refusal that will not pass (a bad token, an invalid
  field) marks that platform's delivery `failed` with the error.

```bash
blokctl add recipe ad-conversions    # adds the meta-capi, google-ads, ga4 and tiktok connectors
blokctl connection add meta-capi --name metaCapi --field pixelId=<dataset id> --field accessToken=<token>
blokctl connection add tiktok --name tiktok --field pixelCode=<pixel code> --field accessToken=<token>
AD_EVENTS_SECRET=whsec_... BLOK_PUBLIC_ADS_META=on BLOK_PUBLIC_ADS_TIKTOK=on blokctl dev --workers
```

## The pixel and the event id

The browser pixel and this recipe report the same purchase; the platforms keep one only when both carry the same
id. Make the id when the order is created and use it in both places: `fbq('track', 'Purchase', {...}, {eventID: id})`,
`gtag('event', 'purchase', {transaction_id: id, ...})`, `ttq.track('CompletePayment', {...}, {event_id: id})`, and
`eventId: id` here. Keep the click ids and cookies (`_fbc`, `_fbp`, `gclid`, `ttclid`, `_ttp`, the `_ga` client id),
the buyer's IP and user agent with the order at checkout: the sale event usually comes from a payment webhook, which
has none of them.

## Hashing

- E-mail: trimmed and lowercased (`text/normalize@1`), then SHA-256 hex. Google also drops the dots before `@` of
  `gmail.com` addresses before hashing; this recipe sends one e-mail hash to every platform, so such an address
  matches less often at Google.
- Phone: read with `phone/parse@1` (Brazil by default, `+55...` for others), then two hashes: of `+E.164` (Google, GA4,
  TikTok) and of the digits without `+` (Meta's form). A number that does not parse is sent as no phone.
- Only the hashes are stored (`ad_sales`), queued and sent; the clear values stay in the request.

## Feeding it sales

From your payment webhook (the `pix-checkout` recipe's, for instance), after the step that marks the order paid:

```json
{
  "name": "conversion",
  "node": "workflows/ads/sale@1",
  "if": "${moved.rowsAffected} == 1",
  "inputs": { "eventId": "${order.rows.0.id}", "valueCents": "${order.rows.0.amountCents}", "eventTime": "${order.rows.0.paidAtUnix}", "email": "${order.rows.0.email}" }
}
```

(read the order, with what was kept at checkout, in a `db/query@1` step first). From another service, sign the body
with `webhook/sign@1` and post it with `http/request@1`.

## Notes

- **Google Ads** accepts offline click conversions only from developer tokens that used them before June 2026 or are
  allowlisted (see the google-ads README); others fail as `forbidden`, kept as `failed` here.
- **`"default": null` in a body schema does nothing** in BLOK today (the host reads a null default as no default), so
  the optional fields are left absent and read as NULL by the queries; `text/template@1` turns an absent e-mail or
  phone into an empty text, which the record query stores as no hash.

Tested by `tests/ad-conversions.test.ts` against the four connectors' fakes: a sale sent to all four with the event
id and the right hashes (and no clear e-mail anywhere); the same sale twice sending nothing more; a sale with no
Google click skipping Google and one with no e-mail or phone sending no hashes; a wrong signature refused; one
platform refusing for good while the others go through; and a Meta outage retried until it is sent.
