// The neo4j nodes against the fake Neo4j: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import query from "../nodes/v1/neo4j/query/query";
import queryContract from "../nodes/v1/neo4j/query/query.contract.json";
import write from "../nodes/v1/neo4j/write/write";
import writeContract from "../nodes/v1/neo4j/write/write.contract.json";
import upsertNodes from "../nodes/v1/neo4j/upsert-nodes/upsert-nodes";
import upsertNodesContract from "../nodes/v1/neo4j/upsert-nodes/upsert-nodes.contract.json";
import upsertRelationships from "../nodes/v1/neo4j/upsert-relationships/upsert-relationships";
import upsertRelationshipsContract from "../nodes/v1/neo4j/upsert-relationships/upsert-relationships.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { username: "fake-neo4j-username", password: "fake-neo4j-password" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { neo4j: { ...conn, url: fake.url } },
  ...over,
});

describe("neo4j/query@1", () => {
  const input = { statement: "MATCH (p:Person) RETURN p.name AS name, p", params: { x: 1 } };

  test("POST /db/neo4j/query/v2: what it sends and what it answers", async () => {
    const out = await query(input as any, ctx());
    expect(out).toEqual({ rows: [ { name: "Ana", p: { elementId: "4:x:0", labels: [ "Person" ], properties: { name: "Ana" } } } ] } as any);
    fits(out, queryContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/db/neo4j/query/v2");
    expect(req.body).toEqual({ statement: "MATCH (p:Person) RETURN p.name AS name, p", parameters: { x: 1 }, accessMode: "READ", includeCounters: true });
  });

  test("an error inside a 202, a deadlock, a wrong statement", async () => {
    for (const [status, code, want] of [[202, "Neo.ClientError.Statement.ArithmeticError", "invalid_input"], [400, "Neo.TransientError.Transaction.DeadlockDetected", "upstream_unavailable"], [400, "Neo.ClientError.Statement.SyntaxError", "invalid_input"]] as const) {
      fake.script({ path: "/db/neo4j/query/v2", status, body: { errors: [{ code, message: "the reason given" }] } });
      expect((await failure(query(input, ctx()), queryContract, conn)).code).toBe(want);
    }
  });

  test("another database", async () => {
    await query(input, ctx({ connections: { neo4j: { ...conn, database: "outra", url: fake.url } } })).catch(() => {});
    expect(fake.requests[0]!.path).toBe("/db/outra/query/v2");
  });
});

describe("neo4j/write@1", () => {
  const input = { statement: "CREATE (p:Person {name: $name}) RETURN p.name AS name, p", params: { name: "Ana" } };

  test("POST /db/neo4j/query/v2: what it sends and what it answers", async () => {
    const out = await write(input as any, ctx());
    expect(out).toEqual({ status: "done", rows: [ { name: "Ana", p: { elementId: "4:x:0", labels: [ "Person" ], properties: { name: "Ana" } } } ], changes: { nodesCreated: 1, nodesDeleted: 0, relationshipsCreated: 0, relationshipsDeleted: 0, propertiesSet: 1 } } as any);
    fits(out, writeContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/db/neo4j/query/v2");
    expect(req.body).toEqual({ statement: "CREATE (p:Person {name: $name}) RETURN p.name AS name, p", parameters: { name: "Ana" }, accessMode: "WRITE", includeCounters: true });
  });

  test("a step that has started before sends nothing: maybe_done", async () => {
    const out = await write(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_done");
    fits(out, writeContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("atLeastOnce: a repeated step runs it again", async () => {
    expect((await write({ ...input, atLeastOnce: true }, ctx({ stepStarts: 2 }))).status).toBe("done");
  });

  test("a value a constraint keeps unique: conflict", async () => {
    fake.script({ path: "/db/neo4j/query/v2", status: 400, body: { errors: [{ code: "Neo.ClientError.Schema.ConstraintValidationFailed", message: "Node(0) already exists" }] } });
    expect((await failure(write(input, ctx()), writeContract, conn)).code).toBe("conflict");
  });
});

describe("neo4j/upsert-nodes@1", () => {
  const input = { label: "Person", key: "email", items: [ { email: "ana@example.com", name: "Ana" } ] };

  test("POST /db/neo4j/query/v2: what it sends and what it answers", async () => {
    const out = await upsertNodes(input as any, ctx());
    expect(out).toEqual({ count: 1, created: 1 } as any);
    fits(out, upsertNodesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/db/neo4j/query/v2");
    expect(req.body).toEqual({ statement: "UNWIND $items AS item MERGE (n:`Person` {`email`: item[$key]}) SET n += item RETURN count(*) AS total", parameters: { items: [ { email: "ana@example.com", name: "Ana" } ], key: "email" }, accessMode: "WRITE", includeCounters: true });
  });
});

describe("neo4j/upsert-relationships@1", () => {
  const input = { type: "BOUGHT", from: { label: "Person", key: "email" }, to: { label: "Product", key: "sku" }, items: [ { from: "ana@example.com", to: "p1", properties: { at: "2026-01-01" } } ] };

  test("POST /db/neo4j/query/v2: what it sends and what it answers", async () => {
    const out = await upsertRelationships(input as any, ctx());
    expect(out).toEqual({ count: 1, created: 1 } as any);
    fits(out, upsertRelationshipsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/db/neo4j/query/v2");
    expect(req.body).toEqual({ statement: "UNWIND $items AS item MATCH (a:`Person` {`email`: item.from}) MATCH (b:`Product` {`sku`: item.to}) MERGE (a)-[r:`BOUGHT`]->(b) SET r += item.properties RETURN count(*) AS total", parameters: { items: [ { from: "ana@example.com", to: "p1", properties: { at: "2026-01-01" } } ] }, accessMode: "WRITE", includeCounters: true });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [query, { statement: "MATCH (p:Person) RETURN p.name AS name, p", params: { x: 1 } }, queryContract, "/db/neo4j/query/v2"],
  [write, { statement: "CREATE (p:Person {name: $name}) RETURN p.name AS name, p", params: { name: "Ana" } }, writeContract, "/db/neo4j/query/v2"],
  [upsertNodes, { label: "Person", key: "email", items: [ { email: "ana@example.com", name: "Ana" } ] }, upsertNodesContract, "/db/neo4j/query/v2"],
  [upsertRelationships, { type: "BOUGHT", from: { label: "Person", key: "email" }, to: { label: "Product", key: "sku" }, items: [ { from: "ana@example.com", to: "p1", properties: { at: "2026-01-01" } } ] }, upsertRelationshipsContract, "/db/neo4j/query/v2"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a 429 that names a wait: BLOK gets it as retryAfterMs", async () => {
    fake.script({ path, status: 429, headers: { "retry-after": "30" }, body: refusal(429, "slow down") });
    expect(await failure(run(input, ctx()), contract, conn)).toMatchObject({ code: "rate_limited", retryAfterMs: 30_000 });
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { neo4j: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
