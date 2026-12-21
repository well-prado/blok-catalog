# privacy-center

LGPD/GDPR self-service for the signed-in user, as Inertia pages: one privacy page where the user sees and changes
their consents, downloads everything the app keeps about them, asks for their account to be deleted (typing DELETE,
with a waiting period they can cancel) and follows each request's status. No node code: everything the data-subject
rights need comes from `@blok/privacy` (consent history, export and erasure over the app's privacy map, receipts) and
`@blok/audit` (the audit trail); the recipe is the glue: the page, its forms, flash messages, redirects, the request
list, the grace period and the queued erasure, plus a privacy map for `@blok/auth`'s tables.

`@blok/privacy` already ejects JSON routes (`POST /privacy/consents`, `POST /privacy/export`, and the admin routes
`POST /privacy/subjects/:subject/export|erase`); this recipe puts its pages on top under `/privacy` and
`/privacy/center/*` and leaves those routes as they are (but see *The block's own export route* below).

| Workflow | What it does |
|---|---|
| `GET /privacy` | Page `Privacy/Center`: `purposes` (each purpose of `privacy_center_purposes` with the user's current decision: `state` granted, revoked or unset, `decidedAt`, `decidedTerms`, `outdated` 1 when decided under older terms), `requests` (the user's last 50, newest first: `kind` export or erase, `status`, `createdAt`, `dueAt`, `expiresAt`, `doneAt`), `eraseGraceDays`, `exportValidDays` |
| `POST /privacy/center/consents` | `{purpose, granted}`: `privacy/consent-record@1` under the purpose's `terms_version` (never one the browser sends), then back to `/privacy` with a flash; a purpose the app does not list goes back with `errors.purpose` |
| `POST /privacy/center/export` | Records an export request, ready at once, whose link works for `export_valid_days` (7); back to `/privacy` with a flash |
| `GET /privacy/center/exports/:id` | The JSON file (`content-disposition: attachment`): `privacy/export@1` for the signed-in user (sign-in codes and links matched by the account's e-mail), then `privacy.exported` in the `privacy` audit stream by the user's SHA-256. Another user's request is a 404, an expired link a 410. The export is made at download time, never stored |
| `POST /privacy/center/erase` | `{confirm: "DELETE"}` (else `errors.confirm`); a second open deletion goes back with `errors.confirm`. Writes the request (`scheduled`, due in `erase_grace_days`, 7) and queues its job at that time in one `transaction` |
| `POST /privacy/center/erase/cancel` | Cancels the scheduled deletion (`errors.conflict` when there is none, or it already started) |
| queue `privacy-center-erase` | At the due time: claims the request while still `scheduled` (a cancelled one ends here), `privacy/erase@1` over the privacy map, `privacy.erased` in the audit trail by the user's SHA-256, the request marked `done` with the receipt id (`blok_privacy_requests`) |

Every route is `auth: required`; a visitor who is not signed in is sent to the login page blok.json names.

```bash
blokctl add recipe privacy-center       # also adds @blok/auth, @blok/audit and @blok/privacy
blokctl add spa                         # the React page app (client/), if the app has none
mkdir -p client/src/pages/Privacy && cp templates/privacy-center/Center.tsx client/src/pages/Privacy/Center.tsx
# blok.json: "inertia": { "login": "/login" }  (your sign-in page)
cd client && bun install && cd .. && blokctl dev --workers
```

The page component ships in `templates/privacy-center/Center.tsx` because a recipe ejects only `workflows/`,
`queries/`, `migrations/` and `templates/`; copy it into `client/src/pages/Privacy/`. It is typed by
`BlokPages["Privacy/Center"]` (`.blok/pages.d.ts`, from the steps' `output` schemas), so `tsc` fails if the page and
the workflow drift apart. It is plain React with no styling: restyle it freely.

## The privacy map

`@blok/privacy` exports and erases what `blok_privacy_map` lists. The recipe's migration maps:

| Table | Matched by | Erasure | Exported columns |
|---|---|---|---|
| `blok_auth_users` | `id` | delete | `id`, `email`, `created_at` (never `password_hash`) |
| `blok_auth_refresh_tokens`, `blok_auth_api_keys`, `blok_auth_totp` | `user_id` | delete | dates, key names and prefixes, never hashes or secrets |
| `blok_auth_codes`, `blok_auth_magic_links` | `email` (the account's) | delete | dates |
| `privacy_center_requests` | `subject` | anonymize (`subject` becomes `erased_<hex>`) | the request, without the subject |
| `blok_privacy_consents` (the block's own row) | `subject` | delete | everything |

**Add a row for every table of yours that holds a user's data**, in a migration of your own (`blokctl migrate new
privacy_map`), as the comments at the top of `@blok/privacy`'s migration show: `delete`, `anonymize` (orders you must
keep for tax, unlinked from the user) or `keep` (a legal hold). To keep consent proofs after an erasure, set
`blok_privacy_consents` to `keep`.

## Things to change

- **Purposes.** `privacy_center_purposes` lists what the app asks consent for, each with its `terms_version`; change
  it with a migration. Raising a purpose's `terms_version` shows every earlier decision as `outdated` until the user
  decides again.
- **Grace period and link lifetime.** `privacy_center_settings` (`erase_grace_days` 7, `export_valid_days` 7); change
  them with a migration (`UPDATE privacy_center_settings SET erase_grace_days = 15`). A request already scheduled
  keeps its due time.
- **Workers.** The deletion is a queued job with `runAt`: run `blokctl serve --workers` (or `dev --workers`), or it
  never runs.
- **Telling the user.** The block does not e-mail; to send "your export is ready" or "your account will be deleted on
  ..." add a `resend/send-email@1` (or any `email/send@1`) step, or queue a job, after the request is written.
- **Signing out.** After the erasure the account's refresh tokens are gone, so the session cannot be renewed, but an
  access token already issued works until it expires; the user's rows are gone, so they see an empty page.

## The block's own export route

`@blok/privacy`'s self-service `POST /privacy/export` calls `privacy/export@1` with the subject only, so once the map
has a row matched by e-mail (this recipe's `blok_auth_codes` and `blok_auth_magic_links`) it fails with
`missing_identifier` (500). Use `GET /privacy/center/exports/:id`, which passes the account's e-mail, or add the same
`user-email` query step to that workflow, or remove the two e-mail rows from the map if you never turn on sign-in by
code or link.

Tested by `tests/privacy-center.test.ts` under `blokctl dev --workers`, users signed in with dev session cookies and
their `@blok/auth` rows written into the dev database: a visitor sent to the login page, the page as an Inertia visit,
consents granted, revoked and outdated by new terms with their history, an unknown purpose back with its error, an
export listed, downloaded by its owner (without password hashes, audited), refused to another user (404) and once
expired (410), another user's page without the requests, the deletion confirmation, the grace period, a second
deletion refused, cancelling (twice), the job erasing the account (rows gone, the request anonymized and done, the
receipt and the audit entry by SHA-256), and a cancelled deletion whose job comes due erasing nothing.
