# contentful

Read [Contentful](https://www.contentful.com/developers/docs/references/content-delivery-api/) content from a BLOK app
through the Content Delivery API (published content) or the Content Preview API (drafts): a list of entries by content
type and search parameters, or one entry by id, each with the entries and assets it links to.

| Node | What it does | Effects |
|---|---|---|
| `contentful/get-entries@1` | `{contentType?, query?, limit?, skip?, order?, locale?, include?}` → `{total, skip, limit, items, includes?}` | none |
| `contentful/get-entry@1` | `{entryId, locale?, include?}` → `{entry, includes}` | none |

An entry is `{id, contentType, createdAt?, updatedAt?, locale?, revision?, tags, fields}`: `fields` as Contentful
answers them, where a link to another entry or an asset is `{sys: {type: "Link", linkType, id}}`, found by `id` in
`includes.entries` or `includes.assets`. An asset is `{id, title?, description?, url?, fileName?, mimeType?, size?,
width?, height?}`, its `url` with `https:` (Contentful answers it protocol-relative).

`query` holds any other search parameter Contentful documents, each a string, number or boolean:
`{"fields.slug": "hello"}`, `{"fields.tags[in]": "a,b"}`, `{"sys.updatedAt[gte]": "2026-01-01"}`, `{"query": "full
text"}`. A `fields.*` filter needs `contentType` (Contentful's rule, checked before sending); `query` may not set
`limit`, `skip`, `order`, `locale`, `include` or `content_type` again. `limit` defaults to 100 (Contentful allows 1000);
page with `skip` while `skip + limit < total`.

`get-entry` asks the collection endpoint for `sys.id` (`include` 2 by default), since the single-entry endpoint answers
no includes; an id with no entry is `not_found`.

Errors (the catalog's common codes, with Contentful's error id and message, `InvalidQuery: ...`): `invalid_input` (a
query Contentful refuses, a malformed id, a reserved or nested `query` value), `unauthorized` (401 `AccessTokenInvalid`,
or a connection without `accessToken` or `spaceId`), `forbidden` (403), `not_found` (an unknown space or environment;
an entry id with no entry), `rate_limited` (429), `upstream_unavailable` (a 5xx, a dropped connection), `timeout` (10
s). Both nodes only read, so `rate_limited`, `upstream_unavailable` and `timeout` are retryable.

## Connection

`contentful`, provider `contentful`:

- `spaceId`: Settings → General settings.
- `environment`: optional, default `master`.
- `accessToken` (secret): a Content Delivery API token (Settings → API keys), sent as `Authorization: Bearer`; for
  drafts, the Content Preview API token with `apiBase` `https://preview.contentful.com`.
- `apiBase`: optional, default `https://cdn.contentful.com` (the tests point it at the fake).

```bash
blokctl connection add contentful --name contentful --field spaceId=<space> --field accessToken=<delivery token>
```

## Use it

`examples/contentful-post.json` is ejected as `workflows/v1/contentful-post/contentful-post.json`: `GET /articles/:slug`
answers the `blogPost` entry with that slug and what it links to, or 404.

## Fake and tests

`fake/server.ts` is one space's Delivery API on `kit/fake-http.ts`: entries filtered by `content_type`, `sys.id` and
`fields.*` equality, one-field order, `limit`/`skip`, includes one level deep, and Contentful's `{sys: {type: "Error"}}`
bodies. A test scripts 400, 403, 429, a 5xx or a dropped connection; `timeout` is tested with a fetch that throws a
`TimeoutError`.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone: prints its URL, space and token
```

## Example step

From `examples/contentful-post.json`:

```json
{
  "name": "posts",
  "node": "contentful/get-entries@1",
  "inputs": {
    "contentType": "blogPost",
    "query": { "fields.slug": "${request.params.slug}" },
    "limit": 1,
    "include": 2
  },
  "connect": { "contentful": "contentful" }
}
```

## Changelog

- 0.1.0 (2026-12-21): first version, with `contentful/get-entries@1` and `contentful/get-entry@1` (Plane CLOUD-184).
