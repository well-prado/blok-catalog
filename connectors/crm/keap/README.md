# keap

Keep Keap contacts up to date, tag them to start automations, and write notes.

| Node | What it does | Effects |
|---|---|---|
| `keap/upsert-contact@1` | Creates a contact, or updates the one with the same address. `{email, firstName?, lastName?, phone?, jobTitle?, company?, customFields?}` → `{contact}` | `keap.write` |
| `keap/find-contacts@1` | Finds contacts by address or name, a page at a time. `{email?, firstName?, lastName?, limit?, cursor?}` → `{contacts, cursor}` | none |
| `keap/apply-tag@1` | Puts a tag on contacts, or takes it off; a tag starts the automations that wait for it. `{tagId, contactIds, remove?}` → `{done}` | `keap.write` |
| `keap/add-note@1` | Writes a note on a contact. `{contactId, userId, text, title?, type?}` → `{status, id?}` | `keap.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Keap's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`keap`, provider `keap`:

- `accessToken`: A personal access token, a service account key or an OAuth 2 access token (secret).
- `apiBase`: Optional. Default https://api.infusionsoft.com/crm/rest/v2; the tests point it at the fake.

```bash
blokctl connection add keap --name keap --field accessToken=<accessToken>
```

## Writing twice

Keap takes no idempotency key. So `add-note` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "upsertContact", "node": "keap/upsert-contact@1", "inputs": { "email": "ada@example.com", "firstName": "Ada" }, "connect": { "keap": "keap" } }
```

```json
{ "name": "findContacts", "node": "keap/find-contacts@1", "inputs": { "email": "ada@example.com", "lastName": "Lovelace" }, "connect": { "keap": "keap" } }
```

```json
{ "name": "applyTag", "node": "keap/apply-tag@1", "inputs": { "tagId": "3", "contactIds": [ "7" ] }, "connect": { "keap": "keap" } }
```

```json
{ "name": "addNote", "node": "keap/add-note@1", "inputs": { "contactId": "7", "userId": "1", "text": "Called", "type": "Call" }, "connect": { "keap": "keap" } }
```

## Use it

`examples/keap-upsert-contact.json` is ejected as `workflows/v1/keap-upsert-contact/keap-upsert-contact.json`: `POST /keap/upsert-contact` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developer.keap.com/docs/restv2/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add keap --name keap-app --field clientId=... --field clientSecret=...
blokctl connection connect keap --connector keap
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. `full` is the only scope Keap has.

## Changelog

- 0.1.1: `blokctl connection connect` signs in and renews the token (Plane CAT-105).
- 0.1.0: first release.
