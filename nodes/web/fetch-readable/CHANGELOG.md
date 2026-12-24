# Changelog

## 1.0.2

- A call that runs out of time says "timeout", not the number 23 (CAT-61).

## 1.0.1 (2026-12-24)

- A `rate_limited` error carries the service's wait as `retryAfterMs`, so BLOK tries again only after it.

## 1.0.0 (2026-12-20)

- First version: a page's title and main content as Markdown, with an SSRF guard at every redirect, a byte cap and a timeout; or HTML given inline.
