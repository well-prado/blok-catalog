# Changelog

## 1.0.2

- A call that runs out of time says "timeout", not the number 23 (CAT-61).

## 1.0.1 (2026-12-24)

- A step the service refused with `rate_limited` is sent again (contract `nothingDone`). A limit reached after another
  field of the mutation ran is `upstream_unavailable`, since something was done.

## 1.0.0 (2026-12-24)

- First version: a query or a mutation, errors in a 200 answer included.
