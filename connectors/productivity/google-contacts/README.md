# google-contacts

Create, change, find and list a Google account's contacts through the People API.

| Node | What it does | Effects |
|---|---|---|
| `google-contacts/create-contact@1` | Creates a contact. `{firstName?, lastName?, emails?, phones?, company?, jobTitle?}` → `{status, id?}` | `google-contacts.write` |
| `google-contacts/update-contact@1` | Changes a contact. Each list that is given (emails, phones) replaces the whole one it had. `{contactId, firstName?, lastName?, emails?, phones?, company?, jobTitle?}` → `{id, name, emails, phones, company, jobTitle}` | `google-contacts.write` |
| `google-contacts/search-contacts@1` | Finds contacts whose name, e-mail, phone or company starts with the words. `{query, limit?}` → `{contacts}` | none |
| `google-contacts/list-contacts@1` | Lists the account's contacts, the last changed first. `{limit?, pageToken?}` → `{contacts, nextPageToken}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in the Google People API's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. A 403 whose reason is a rate limit is `rate_limited`, a spent daily quota `quota_exceeded`.

## Connection

`google`, provider `google`:

- `accessToken`: A Google OAuth 2.0 access token with the contacts scope (secret). BLOK renews it for a connected account.
- `apiBase`: Optional. Default https://people.googleapis.com; the tests point it at the fake.

```bash
blokctl connection add google --name google --field accessToken=<accessToken>
```

## Writing twice

the Google People API takes no idempotency key. So `create-contact` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createContact", "node": "google-contacts/create-contact@1", "inputs": { "firstName": "Ada", "emails": [ "ada@example.com" ] }, "connect": { "google": "google" } }
```

```json
{ "name": "updateContact", "node": "google-contacts/update-contact@1", "inputs": { "contactId": "people/c1", "phones": [ "+5511999990000" ] }, "connect": { "google": "google" } }
```

```json
{ "name": "searchContacts", "node": "google-contacts/search-contacts@1", "inputs": { "query": "ada" }, "connect": { "google": "google" } }
```

```json
{ "name": "listContacts", "node": "google-contacts/list-contacts@1", "inputs": { "limit": 1 }, "connect": { "google": "google" } }
```

## Use it

`examples/google-contacts-create-contact.json` is ejected as `workflows/v1/google-contacts-create-contact/google-contacts-create-contact.json`: `POST /google-contacts/create-contact` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.google.com/people/api/rest) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add google --name google-app --field clientId=... --field clientSecret=...
blokctl connection connect google --connector google-contacts
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Turn on this API in the Google Cloud project of the client. While the project's consent
screen is in Testing, Google ends the sign-in after seven days: publish it, or keep it Internal to your Workspace.

## Changelog

- 0.1.2: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.1.0: first release.
