# google-language

Find the sentiment, the names and the subject of a text with Google Cloud Natural Language.

| Node | What it does | Effects |
|---|---|---|
| `google-language/analyze-sentiment@1` | Says how positive or negative a text is, as a whole and by sentence. `{text, language?}` → `{score, magnitude, language, sentences}` | none |
| `google-language/analyze-entities@1` | Finds the people, places, companies, dates and other names in a text. `{text, language?}` → `{entities, language}` | none |
| `google-language/classify-text@1` | Says what a text is about, in Google's categories. `{text, language?}` → `{categories}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in Google Cloud Natural Language's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`google`, provider `google`:

- `accessToken`: A Google OAuth 2.0 access token with the cloud-language scope (secret). BLOK renews it for a connected account.
- `apiBase`: Optional. Default https://language.googleapis.com; the tests point it at the fake.

```bash
blokctl connection add google --name google --field accessToken=<accessToken>
```

## Steps

```json
{ "name": "analyzeSentiment", "node": "google-language/analyze-sentiment@1", "inputs": { "text": "I love it." }, "connect": { "google": "google" } }
```

```json
{ "name": "analyzeEntities", "node": "google-language/analyze-entities@1", "inputs": { "text": "Ada lives in London.", "language": "en" }, "connect": { "google": "google" } }
```

```json
{ "name": "classifyText", "node": "google-language/classify-text@1", "inputs": { "text": "The team won the match." }, "connect": { "google": "google" } }
```

## Use it

`examples/google-language-analyze-sentiment.json` is ejected as `workflows/v1/google-language-analyze-sentiment/google-language-analyze-sentiment.json`: `POST /google-language/analyze-sentiment` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://cloud.google.com/natural-language/docs/reference/rest) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Signing in

BLOK can sign in and renew the token itself. Make an OAuth client at the service, keep it in a connection, and connect:

```bash
blokctl connection add google --name google-app --field clientId=... --field clientSecret=...
blokctl connection connect google --connector google-language
```

The sign-in asks for the scopes of the Nodes your workflows use (`auth` in `connector.json`), and the step names the
account like any connection. Turn on this API in the Google Cloud project of the client. While the project's consent
screen is in Testing, Google ends the sign-in after seven days: publish it, or keep it Internal to your Workspace.

## Changelog

- 0.1.2: `blokctl connection connect` signs in and renews the token; `auth` and `test` in `connector.json` (Plane CAT-99).
- 0.1.0: first release.
