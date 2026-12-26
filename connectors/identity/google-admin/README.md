# google-admin

Create, suspend and list the users of a Google Workspace, and put them in groups.

| Node | What it does | Effects |
|---|---|---|
| `google-admin/create-user@1` | Creates a user; an address that is taken is a conflict. `{email, firstName, lastName, password, keepPassword?, orgUnit?, recoveryEmail?}` → `{user}` | `google.directory` |
| `google-admin/update-user@1` | Suspends a user, lets them in again, or changes their name or unit. `{user, suspended?, firstName?, lastName?, orgUnit?}` → `{user}` | `google.directory` |
| `google-admin/list-users@1` | Lists or searches the account's users, a page at a time. `{query?, limit?, cursor?}` → `{users, cursor}` | none |
| `google-admin/add-to-group@1` | Puts somebody in a group; who is already there is a conflict. `{group, email, role?}` → `{memberId, role}` | `google.directory` |
| `google-admin/remove-from-group@1` | Takes somebody out of a group. `{group, member}` → `{removed}` | `google.directory` |

Errors are the catalog's common codes (STANDARD.md), the message in Google Workspace Admin's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`google`, provider `google`:

- `accessToken`: An administrator's Google OAuth 2.0 access token (secret) with admin.directory.user and admin.directory.group. BLOK renews it for a connected account.
- `apiBase`: Optional. Default https://admin.googleapis.com; the tests point it at the fake.

```bash
blokctl connection add google --name google --field accessToken=<accessToken>
```

## Steps

```json
{ "name": "createUser", "node": "google-admin/create-user@1", "inputs": { "email": "ada@example.com", "firstName": "Ada", "lastName": "Lovelace", "password": "first-day" }, "connect": { "google": "google" } }
```

```json
{ "name": "updateUser", "node": "google-admin/update-user@1", "inputs": { "user": "1090", "suspended": true }, "connect": { "google": "google" } }
```

```json
{ "name": "listUsers", "node": "google-admin/list-users@1", "inputs": { "query": "isSuspended=false" }, "connect": { "google": "google" } }
```

```json
{ "name": "addToGroup", "node": "google-admin/add-to-group@1", "inputs": { "group": "g1", "email": "ada@example.com" }, "connect": { "google": "google" } }
```

```json
{ "name": "removeFromGroup", "node": "google-admin/remove-from-group@1", "inputs": { "group": "g1", "member": "m1" }, "connect": { "google": "google" } }
```

## Use it

`examples/google-admin-create-user.json` is ejected as `workflows/v1/google-admin-create-user/google-admin-create-user.json`: `POST /google-admin/create-user` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.google.com/workspace/admin/directory/reference/rest/v1) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add google --name google-app --field clientId=... --field clientSecret=...
blokctl connection connect google --connector google-admin
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Turn on this API in the Google Cloud project of the client. While the project's consent
screen is in Testing, Google ends the sign-in after seven days: publish it, or keep it Internal to your Workspace.

## Changelog

- 0.1.1: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.1.0: first release.
