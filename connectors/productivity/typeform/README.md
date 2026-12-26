# typeform

List Typeform forms and read their responses, all or only the new ones, and check Typeform's webhooks.

| Node | What it does | Effects |
|---|---|---|
| `typeform/list-forms@1` | Lists the forms. `{search?, page?, limit?}` → `{forms, total, pages}` | none |
| `typeform/list-responses@1` | Lists a form's finished responses, the newest first. `{formId, since?, until?, query?, limit?, before?}` → `{responses, total, before}` | none |
| `typeform/list-new-responses@1` | Lists the responses sent since the run before, the oldest first, for a workflow that runs on a schedule. The first run answers nothing and the cursor to keep. `{formId, cursor?}` → `{responses, cursor, more}` | none |
| `typeform/verify-webhook@1` | Checks the Typeform-Signature of a webhook and answers the response in it. `{signature, body}` → `{eventId, formId, response}` | none |
| `typeform/ensure-webhook@1` | Leaves one webhook of a form at an address, however many times it runs. `{url, formId, tag, partial?}` → `{status, webhookId}` | `typeform.webhook` |
| `typeform/delete-webhook@1` | Deletes a form's webhook by its tag. `{formId, tag}` → `{deleted}` | `typeform.webhook` |

Errors are the catalog's common codes (STANDARD.md), the message in Typeform's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## The webhook registers itself

`ensure-webhook` leaves one webhook under its `tag`, whether it runs once or a hundred times, and a new domain moves it. Use a tag
for each environment, so that a preview makes one of its own instead of taking production's.

```json
{"name": "webhook", "node": "typeform/ensure-webhook@1", "inputs": {"url": "${env.BLOK_PUBLIC_URL}/hooks/typeform", "formId": "abc", "tag": "${env.BLOK_PUBLIC_ENVIRONMENT}"}, "connect": {"typeform": "typeform"}}
```

The recipe `service-webhooks` runs such a step at publish and every hour.

## Connection

`typeform`, provider `typeform`:

- `token`: A personal access token with forms:read and responses:read (secret).
- `webhookSecret`: Optional. The words typed as the webhook's secret (secret), for verify-webhook.
- `apiBase`: Optional. Default https://api.typeform.com; an account with its data in Europe uses https://api.eu.typeform.com.

```bash
blokctl connection add typeform --name typeform --field token=<token>
```

`list-new-responses` is for a cron workflow: keep the `cursor` it answers (a row of your own, or `kv`) and give it back on the next run.
The first run answers no responses, only where to start. Typeform says a response can take some minutes to show up in the API: use its
webhook and `verify-webhook` when it can not wait.

## Steps

```json
{ "name": "listForms", "node": "typeform/list-forms@1", "inputs": {}, "connect": { "typeform": "typeform" } }
```

```json
{ "name": "listResponses", "node": "typeform/list-responses@1", "inputs": { "formId": "F1", "limit": 1 }, "connect": { "typeform": "typeform" } }
```

```json
{ "name": "listNewResponses", "node": "typeform/list-new-responses@1", "inputs": { "formId": "F1", "cursor": "2026-12-01T09:00:00Z|r0" }, "connect": { "typeform": "typeform" } }
```

```json
{ "name": "verifyWebhook", "node": "typeform/verify-webhook@1", "inputs": { "signature": "${request.headers.typeform-signature}", "body": "${request.rawBody}" }, "connect": { "typeform": "typeform" } }
```

## Use it

`examples/typeform-list-forms.json` is ejected as `workflows/v1/typeform-list-forms/typeform-list-forms.json`: `POST /typeform/list-forms` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://www.typeform.com/developers/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
