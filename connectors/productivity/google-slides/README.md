# google-slides

Read a Google Slides presentation's text and fill a template's {{fields}} and images through the Slides API v1.

| Node | What it does | Effects |
|---|---|---|
| `google-slides/read-presentation@1` | Reads a presentation's title and the text of each slide. `{presentationId}` → `{title, slides, url}` | none |
| `google-slides/fill-template@1` | Replaces {{name}} fields all over a presentation with text, and shapes holding {{name}} with images. Repeating it finds nothing left to replace. `{presentationId, values?, images?}` → `{replaced, missing}` | `google-slides.write` |

Errors are the catalog's common codes (STANDARD.md), the message in the Google Slides API's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node. A 403 whose reason is a rate limit is `rate_limited`, a spent daily quota `quota_exceeded`.

## Connection

`google`, provider `google`:

- `accessToken`: A Google OAuth 2.0 access token with the presentations scope (secret). BLOK renews it for a connected account.
- `apiBase`: Optional. Default https://slides.googleapis.com; the tests point it at the fake.

```bash
blokctl connection add google --name google --field accessToken=<accessToken>
```

To make a new deck from a template, copy the template first in Drive (`files.copy`), then `fill-template` on the copy.

## Steps

```json
{ "name": "readPresentation", "node": "google-slides/read-presentation@1", "inputs": { "presentationId": "p1" }, "connect": { "google": "google" } }
```

```json
{ "name": "fillTemplate", "node": "google-slides/fill-template@1", "inputs": { "presentationId": "p1", "values": { "nome": "Ada" }, "images": { "logo": "https://example.com/l.png" } }, "connect": { "google": "google" } }
```

## Use it

`examples/google-slides-read-presentation.json` is ejected as `workflows/v1/google-slides-read-presentation/google-slides-read-presentation.json`: `POST /google-slides/read-presentation` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://developers.google.com/workspace/slides/api/reference/rest) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add google --name google-app --field clientId=... --field clientSecret=...
blokctl connection connect google --connector google-slides
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Turn on this API in the Google Cloud project of the client. While the project's consent
screen is in Testing, Google ends the sign-in after seven days: publish it, or keep it Internal to your Workspace.

## Changelog

- 0.1.3: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.1.0: first release.
