# neo4j

A Neo4j graph (5.19 and newer, or Aura) over its Query API: read and write Cypher, and upsert nodes and relationships in bulk.

| Node | What it does | Effects |
|---|---|---|
| `neo4j/query@1` | Runs a Cypher statement that only reads; one that writes is refused. `{statement, params?}` → `{rows}` | none |
| `neo4j/write@1` | Runs a Cypher statement that writes, in one transaction. `{statement, params?, atLeastOnce?}` → `{status, rows?, changes?}` | `neo4j.write` |
| `neo4j/upsert-nodes@1` | Creates or updates up to 1,000 nodes of a label, found by one property. Repeating it writes the same. `{label, key, items}` → `{count, created}` | `neo4j.write` |
| `neo4j/upsert-relationships@1` | Creates or updates up to 1,000 relationships between nodes that exist. Repeating it writes the same. `{type, from, to, items}` → `{count, created}` | `neo4j.write` |

Errors are the catalog's common codes (STANDARD.md), the message in Neo4j's words: `invalid_input` (400, 422),
`unauthorized` (401), `forbidden` (403), `not_found` (404), `conflict` (409), `provider_rejected` (any other 4xx),
`rate_limited` (429) and `upstream_unavailable` (no answer, a dropped connection, a 5xx). A 429 that asks for 5 seconds
or less is waited for once inside the node.

## Connection

`neo4j`, provider `neo4j`:

- `url`: The HTTP address: http://neo4j:7474, or https://<id>.databases.neo4j.io of Aura.
- `username`: e.g. neo4j
- `password`: Its password (secret).
- `database`: Default neo4j.

```bash
blokctl connection add neo4j --name neo4j --field url=<url> --field username=<username> --field password=<password>
```

A node comes as `{ elementId, labels, properties }`, a relationship with its `type` and both ends. Dates come as text, and an integer over 2^53 loses
its last digits: return `toString(x)`. For retrieval (RAG), query a vector index with `CALL db.index.vector.queryNodes($index, 5, $embedding)`.

## Steps

```json
{ "name": "query", "node": "neo4j/query@1", "inputs": { "statement": "MATCH (p:Person) RETURN p.name AS name, p", "params": { "x": 1 } }, "connect": { "neo4j": "neo4j" } }
```

```json
{ "name": "write", "node": "neo4j/write@1", "inputs": { "statement": "CREATE (p:Person {name: $name}) RETURN p.name AS name, p", "params": { "name": "Ana" } }, "connect": { "neo4j": "neo4j" } }
```

```json
{ "name": "upsertNodes", "node": "neo4j/upsert-nodes@1", "inputs": { "label": "Person", "key": "email", "items": [ { "email": "ana@example.com", "name": "Ana" } ] }, "connect": { "neo4j": "neo4j" } }
```

```json
{ "name": "upsertRelationships", "node": "neo4j/upsert-relationships@1", "inputs": { "type": "BOUGHT", "from": { "label": "Person", "key": "email" }, "to": { "label": "Product", "key": "sku" }, "items": [ { "from": "ana@example.com", "to": "p1", "properties": { "at": "2026-01-01" } } ] }, "connect": { "neo4j": "neo4j" } }
```

## Use it

`examples/neo4j-query.json` is ejected as `workflows/v1/neo4j-query/neo4j-query.json`: `POST /neo4j/query` for a
signed-in caller, with every error code given a status.

## Fake and tests

`fake/server.ts` answers the calls above the way [the public documentation](https://neo4j.com/docs/query-api/current/) shows them; a test scripts each refusal, a 5xx
and a dropped connection. No test reaches the real service.

```bash
bun test             # from this folder, against the fake
bun run fake         # the fake alone
```

## Changelog

- 0.1.0: first release.
