# web/fetch-readable@1

Fetches a web page (http or https) and answers its title and main content (the article, else main, else body; scripts, navigation, footers and forms left out) as Markdown with absolute links. Refuses URLs whose host resolves to a loopback, private, link-local or cloud metadata address, at every redirect too (SSRF). At most maxBytes read (the rest cut, truncated true) and timeoutMs in all. Or give html (and baseUrl) to convert HTML you already have, with no network.

- Input: `baseUrl` string, `html` string, `maxBytes` integer, `timeoutMs` integer, `url` string
- Output: `bytes` integer (required), `contentType` string (required), `markdown` string (required), `title` string (required), `truncated` boolean (required), `url` string
- Errors: `invalid_input`, `forbidden`, `not_found`, `provider_rejected`, `rate_limited`, `upstream_unavailable`, `timeout`
- Effects: `web.read`
- Connections: none
- Add: `blokctl node add web/fetch-readable@1`

## Notes

- SSRF: the host is resolved before each request, every redirect included (at most 5), and the URL is refused when any
  address is loopback, private (10/8, 172.16/12, 192.168/16, 100.64/10, fc00::/7), link-local or metadata
  (169.254/16, fe80::/10), unspecified, multicast or reserved, IPv4-mapped and NAT64 forms included. URLs with a user
  name or password, and schemes other than http and https, are refused. Not covered: DNS rebinding between the check
  and the connection (the fetch resolves the name again); run it where the network also blocks those ranges if that
  matters.
- The extraction is a small built-in one, not Mozilla's Readability: it takes `<article>`, else `<main>`, else
  `role=main`, else `<body>`, drops scripts, styles, navigation, footers, asides and forms, and writes headings,
  paragraphs, lists, quotes, code blocks, links and images as Markdown. Pages that build their content in JavaScript
  come back nearly empty.
- `text/plain` is answered as is; any other type that is not HTML is `invalid_input`.
- Status codes: 401/403 `forbidden`, 404/410 `not_found`, 429 `rate_limited`, other 4xx and too many redirects
  `provider_rejected`, 5xx and network failures `upstream_unavailable`, no answer in `timeoutMs` `timeout`.
- `web.read` is a read: retries are safe.
