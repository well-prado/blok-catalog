# Changelog

## 1.0.1 (2026-12-24)

- A `rate_limited` error carries the service's wait as `retryAfterMs`, so BLOK tries again only after it.

## 1.0.0 (2026-12-20)

- First version: RSS 2.0, RSS 1.0 and Atom items with an SSRF guard, a byte cap and a timeout; or XML given inline.
