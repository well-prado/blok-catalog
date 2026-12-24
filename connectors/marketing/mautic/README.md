# mautic

Create, update and find Mautic contacts and put them in segments, through the Mautic REST API.

| Node | What it does | Effects |
|---|---|---|
| `mautic/create-contact@1` | Creates a contact. `{email?, firstName?, lastName?, phone?, company?, tags?, fields?}` → `{status, id?}` | `mautic.write` |
| `mautic/update-contact@1` | Changes a contact's fields. Repeating it writes the same values again. `{contactId, tags?, fields?}` → `{id, email, firstName, lastName, points}` | `mautic.write` |
| `mautic/find-contacts@1` | Finds contacts by e-mail or with Mautic's search syntax. `{email?, search?, limit?, start?}` → `{contacts, total}` | none |
| `mautic/add-to-segment@1` | Puts a contact in a segment; one that is in it stays in it. `{segmentId, contactId}` → `{added}` | `mautic.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Mautic's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`mautic`, provider `mautic`:

- `url`: The Mautic site's address, e.g. https://mautic.example.com.
- `username`: A Mautic user with API access (HTTP Basic must be on in the API settings).
- `password`: Its password (secret).

```bash
blokctl connection add mautic --name mautic --field url=<url> --field username=<username> --field password=<password>
```

## Writing twice

Mautic takes no idempotency key. So `create-contact` acts only when `ctx.stepStarts` is 1; a step that has
started before answers `{"status": "maybe_created"}` and sends nothing, and `upstream_unavailable` says the write may have happened. A plain
429 did nothing (`nothingDone`), so the retry of a step that got one does send.

## Steps

```json
{ "name": "createContact", "node": "mautic/create-contact@1", "inputs": { "email": "ada@example.com", "firstName": "Ada", "tags": [ "vip" ], "fields": { "city": "Santos" } }, "connect": { "mautic": "mautic" } }
```

```json
{ "name": "updateContact", "node": "mautic/update-contact@1", "inputs": { "contactId": 47, "fields": { "firstname": "Ada" } }, "connect": { "mautic": "mautic" } }
```

```json
{ "name": "findContacts", "node": "mautic/find-contacts@1", "inputs": { "email": "ada@example.com" }, "connect": { "mautic": "mautic" } }
```

```json
{ "name": "addToSegment", "node": "mautic/add-to-segment@1", "inputs": { "segmentId": 3, "contactId": 47 }, "connect": { "mautic": "mautic" } }
```

## Use it

`examples/mautic-create-contact.json` is ejected as `workflows/v1/mautic-create-contact/mautic-create-contact.json`: `POST /mautic/create-contact` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://devdocs.mautic.org/en/latest/rest_api/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
