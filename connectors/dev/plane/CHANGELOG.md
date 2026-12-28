# Changelog

## 0.2.0 - 2026-12-28

- `plane/set-state@1`: move a work item to another state by name (case-insensitive) or UUID, listing the project's existing states when unknown and skipping `PATCH` when the work item is already in that state.

## 0.1.0 - 2026-12-20

- `plane/create-issue@1` and `plane/comment@1`: create a work item and comment on it through the Plane API v1, with ctx.stepKey as external_id so a retry finds the first one.
