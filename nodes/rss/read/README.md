# rss/read@1

Reads an RSS 2.0, RSS 1.0 (RDF) or Atom feed from an http or https URL and answers its title and newest items as {title, link, published, summary, id}, link absolute, published in ISO 8601, summary plain text of at most 500 characters. Refuses URLs whose host resolves to a loopback, private, link-local or cloud metadata address, at every redirect too (SSRF); never expands a DTD entity. At most limit items (default 20), maxBytes read and timeoutMs in all. Or give xml (and baseUrl) to parse a feed you already have, with no network.

- Input: `baseUrl` string, `limit` integer, `maxBytes` integer, `timeoutMs` integer, `url` string, `xml` string
- Output: `format` string (required), `items` array (required), `link` string, `title` string (required), `truncated` boolean (required), `url` string
- Errors: `invalid_input`, `forbidden`, `not_found`, `provider_rejected`, `rate_limited`, `upstream_unavailable`, `timeout`
- Effects: `web.read`
- Connections: none
- Add: `blokctl node add rss/read@1`

## Notes

- Formats: RSS 2.0 (`item`: `title`, `link` else a permalink `guid`, `pubDate`, `description` else `content:encoded`),
  RSS 1.0/RDF (`dc:date`) and Atom (`entry`: the `alternate` link, `published` else `updated`, `summary` else
  `content`). Links are made absolute against the feed's URL (or `baseUrl`); `xml:base` is not applied.
- The XML is read with patterns, not a DTD-aware parser: a DTD entity is never expanded (no XXE, no billion laughs),
  it is left as written.
- SSRF: the same guard as `web/fetch-readable@1` (every redirect, loopback, private, link-local and metadata
  addresses refused; DNS rebinding not covered). A feed over `maxBytes` is refused rather than cut, since a cut feed
  is not XML.
- Status codes as `web/fetch-readable@1`. `web.read` is a read: retries are safe.
