# quickchart

Turn a Chart.js configuration into an image, or into a short URL to put in an e-mail or a chat message, with QuickChart.

| Node | What it does | Effects |
|---|---|---|
| `quickchart/create-chart-url@1` | Makes a short URL that shows the chart. It is not checked before the URL is opened, and the free ones expire. `{chart, width?, height?, background?, format?, version?}` → `{url}` | none |
| `quickchart/render-chart@1` | Draws the chart and answers the image. `{chart, width?, height?, background?, format?, version?}` → `{contentBase64, contentType}` | none |

Errors are the catalog's common codes (STANDARD.md), the message in QuickChart's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`quickchart`, provider `quickchart`, optional: without it the nodes call the public API:

- `apiKey`: Optional (secret). Lifts the free limits.
- `apiBase`: Optional. Default https://quickchart.io; the tests point it at the fake.

```bash
blokctl connection add quickchart --name quickchart 
```

## Steps

```json
{ "name": "createChartUrl", "node": "quickchart/create-chart-url@1", "inputs": { "chart": { "type": "bar" }, "width": 400 }, "connect": { "quickchart": "quickchart" } }
```

```json
{ "name": "renderChart", "node": "quickchart/render-chart@1", "inputs": { "chart": "{type:'bar'}" }, "connect": { "quickchart": "quickchart" } }
```

## Use it

`examples/quickchart-create-chart-url.json` is ejected as `workflows/v1/quickchart-create-chart-url/quickchart-create-chart-url.json`: `POST /quickchart/create-chart-url` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://quickchart.io/documentation/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
