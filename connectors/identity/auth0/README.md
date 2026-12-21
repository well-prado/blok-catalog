# auth0

Manage [Auth0](https://auth0.com/docs/api/management/v2) users from a BLOK app through the Management API: read a user,
and merge their `user_metadata` and `app_metadata`. **Signing users in with Auth0 is the `oidc` connector's job**
(`blokctl add connector oidc`, with `issuer` set to `https://<your-tenant>.auth0.com/`, or the `login-with-google`
recipe pointed at Auth0): Auth0 is a standard OpenID Connect provider, so this connector holds only what OIDC does not
cover.

| Node | What it does | Effects |
|---|---|---|
| `auth0/get-user@1` | `GET /api/v2/users/{userId}` → `{userId, email?, emailVerified?, name?, givenName?, familyName?, nickname?, picture?, phoneNumber?, phoneVerified?, blocked, createdAt?, updatedAt?, lastLogin?, loginsCount?, identities, userMetadata, appMetadata}` | none |
| `auth0/update-user-metadata@1` | `PATCH /api/v2/users/{userId}` with `{userId, userMetadata?, appMetadata?}` (one at least) → `{userId, userMetadata, appMetadata}` | `auth0.write` |

`userId` is the Auth0 user id with its provider prefix (`auth0|...`, `google-oauth2|...`): the `sub` of the user's
id_token, so `${auth.subject}` after an OIDC sign-in.

## The token

Each call uses a Management API token from the client-credentials grant (`POST https://<domain>/oauth/token`,
audience `https://<domain>/api/v2/`), kept in memory per connection until a minute before it expires (Auth0's default
life is 24 hours). A 401 from the API (a revoked token) gets a fresh token and tries the call once more. Create a
Machine to Machine application in the Auth0 dashboard, authorize it for the Auth0 Management API, and grant
`read:users`, plus `update:users` and `update:users_app_metadata` for the update node.

## Metadata merge

Auth0 merges the top-level keys of `user_metadata` and `app_metadata`, replaces a nested object whole, and removes a key
set to `null`. The same patch sent twice leaves the same user, so a retried step changes nothing more; `timeout` is
still not retryable on the update (the catalog's rule for writes without an idempotency key). `app_metadata` is for what
only the app decides (plan, roles); `user_metadata` is what the user may edit.

Errors (the catalog's common codes): `invalid_input` (an empty id, no metadata, a metadata that is not an object, a 400
Auth0 refuses), `unauthorized` (wrong client credentials, or a connection field missing), `forbidden` (the application is
not authorized for the Management API, or lacks a scope), `not_found` (no such user), `rate_limited` (429),
`upstream_unavailable` (a 5xx, a dropped connection), `timeout` (10 s). Messages are Auth0's (`errorCode: message`) and
never carry the secret or a token.

## Connection

`auth0`, provider `auth0`:

- `domain`: the tenant's domain (`your-tenant.us.auth0.com`, or a custom domain).
- `clientId` and `clientSecret` (secret): the Machine to Machine application's credentials.
- `apiBase`: optional, the base to call instead of `https://<domain>` (the tests point it at the fake).

```bash
blokctl connection add auth0 --name auth0 --field domain=<tenant>.us.auth0.com --field clientId=<id> --field clientSecret=<secret>
```

## Use it

`examples/auth0-preferences.json` is ejected as `workflows/v1/auth0-preferences/auth0-preferences.json`: `PUT
/me/preferences` saves the signed-in user's theme and language in their `user_metadata`.

## Fake and tests

`fake/server.ts` is an Auth0 tenant on `kit/fake-http.ts`: the client-credentials token endpoint (checking the audience)
and `GET`/`PATCH /api/v2/users/{id}` with Auth0's merge rules and error bodies. A test scripts 400, 403, 429, a 5xx or a
dropped connection, a short-lived token and a revoked one; `timeout` is tested with a fetch that throws a
`TimeoutError`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL and the client credentials
```

## Example step

From `examples/auth0-preferences.json`:

```json
{
  "name": "save",
  "node": "auth0/update-user-metadata@1",
  "inputs": {
    "userId": "${auth.subject}",
    "userMetadata": { "theme": "${request.body.theme}", "lang": "${request.body.lang}" }
  },
  "connect": { "auth0": "auth0" }
}
```

## Changelog

- 0.1.0 (2026-12-21): first version, with `auth0/get-user@1` and `auth0/update-user-metadata@1` (Plane CLOUD-181).
