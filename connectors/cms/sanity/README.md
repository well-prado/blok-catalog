# sanity

Read and write [Sanity](https://www.sanity.io/docs/http-api) content from a BLOK app over its HTTP API: GROQ queries,
and mutations applied in one transaction. Content stays in Sanity (edited in Sanity Studio); the app's workflows read it
for pages and APIs and write to it from forms, imports or webhooks.

| Node | What it does | Effects |
|---|---|---|
| `sanity/query@1` | `{query, params?, perspective?}` → `{result, ms?}`: `GET /v{apiVersion}/data/query/{dataset}` | none |
| `sanity/mutate@1` | `{mutations, dryRun?}` → `{transactionId, results: [{id, operation}]}`: `POST /v{apiVersion}/data/mutate/{dataset}` | `sanity.write` |

## query

`params` become GROQ `$params` (each sent as `$name=<JSON>`; a key may carry its `$` or not). A query whose URL would
pass 8 kB goes as a POST body instead, as Sanity allows. `perspective` (`published`, `drafts`, `raw`, `previewDrafts`)
picks which documents a token sees. `result` is whatever the query shapes: a list, one document (`[0]`), a number, or
`null`; check for `null` in the workflow (`"if": "${post.result} == null"`) to answer a 404.

## mutate

Each item of `mutations` has exactly one of `create`, `createOrReplace`, `createIfNotExists`, `delete` or `patch`, as
[Sanity's Mutation API](https://www.sanity.io/docs/http-mutations) documents (a `patch` takes `set`, `unset`, `inc`,
`insert`, `ifRevisionID`, ...). They run in one transaction with `returnIds=true&visibility=sync`, so a query right
after sees them. `dryRun: true` validates without writing.

**Replays.** Sanity takes no idempotency key. A `create` without an `_id` therefore gets one made from `ctx.stepKey`
(`blok-<hash>`) and goes as `createIfNotExists`: a replayed step finds the document it made (`operation: "none"`)
instead of making a second one. `createOrReplace`, `delete` and a `patch` with `set`/`unset` repeat to the same
document; a `patch` with `inc` or `insert` does not, which is why `timeout` is not retryable here.

## Errors

The catalog's common codes, with Sanity's own words (`queryParseError: ...`, `mutationError: ...`) as the message:
`invalid_input` (a GROQ error, a malformed mutation, a validation error, an `apiVersion` that is not a date),
`conflict` (a `create` whose `_id` exists, a stale `ifRevisionID`), `unauthorized` (401, or a connection without
`projectId`/`dataset`, or without `token` for `mutate`), `forbidden` (403: the token lacks the permission), `not_found`
(an unknown dataset, a patch of a missing document), `rate_limited` (429), `upstream_unavailable` (a 5xx, a dropped
connection), `timeout` (15 s). `query` retries `timeout` too; `mutate` does not.

## Connection

`sanity`, provider `sanity`:

- `projectId` and `dataset`: from sanity.io/manage or `sanity.config.ts`.
- `token` (secret): optional for queries on a public dataset; a Viewer token for private datasets and drafts, an
  Editor token for `mutate`. Sent as `Authorization: Bearer`.
- `apiVersion`: optional, default `2025-02-19`.
- `apiBase`: optional, instead of `https://<projectId>.api.sanity.io`; `https://<projectId>.apicdn.sanity.io` reads
  through Sanity's CDN (published content, no token), and the tests point it at the fake.

```bash
blokctl connection add sanity --name sanity --field projectId=<id> --field dataset=production --field token=<token>
```

## Use it

`examples/sanity-post.json` is ejected as `workflows/v1/sanity-post/sanity-post.json`: `GET /posts/:slug` answers one
published post, or 404.

## Fake and tests

`fake/server.ts` is one project's dataset on `kit/fake-http.ts`: queries by GET and POST, mutations with Sanity's
create, createIfNotExists, createOrReplace, delete and patch (`set`, `unset`, `inc`, `ifRevisionID`) rules, dry runs,
and Sanity's error bodies. GROQ itself is too big to fake: it knows the few query shapes the tests send, so a query's
meaning is checked only against a real Sanity project. A test scripts 403, 429, a 5xx or a dropped connection;
`timeout` is tested with a fetch that throws a `TimeoutError`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, project, dataset and token
```

## Example step

From `examples/sanity-post.json`:

```json
{
  "name": "post",
  "node": "sanity/query@1",
  "inputs": {
    "query": "*[_type == \"post\" && slug.current == $slug][0]{title, \"slug\": slug.current, publishedAt, body}",
    "params": { "slug": "${request.params.slug}" }
  },
  "connect": { "sanity": "sanity" }
}
```

## Changelog

- 0.1.0 (2026-12-21): first version, with `sanity/query@1` and `sanity/mutate@1` (Plane CLOUD-184).
