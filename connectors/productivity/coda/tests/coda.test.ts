// The coda nodes against the fake Coda: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listRows from "../nodes/v1/coda/list-rows/list-rows";
import listRowsContract from "../nodes/v1/coda/list-rows/list-rows.contract.json";
import upsertRows from "../nodes/v1/coda/upsert-rows/upsert-rows";
import upsertRowsContract from "../nodes/v1/coda/upsert-rows/upsert-rows.contract.json";
import deleteRow from "../nodes/v1/coda/delete-row/delete-row";
import deleteRowContract from "../nodes/v1/coda/delete-row/delete-row.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-coda-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { coda: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("coda/list-rows@1", () => {
  const input = { docId: "d1", table: "Tasks", query: "\"Status\":\"Open\"" };

  test("GET /docs/d1/tables/Tasks/rows: what it sends and what it answers", async () => {
    const out = await listRows(input as any, ctx());
    expect(out).toEqual({ rows: [ { id: "i-1", name: "Write", values: { Name: "Write", Status: "Open" }, updatedAt: "2026-01-01T00:00:00Z", url: "https://coda.io/d/_d1#r1" } ], cursor: "n2" } as any);
    fits(out, listRowsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/docs/d1/tables/Tasks/rows");
    expect(Object.fromEntries(req.query)).toEqual({ query: "\"Status\":\"Open\"", useColumnNames: "true", valueFormat: "simple", limit: "100" });
  });
});

describe("coda/upsert-rows@1", () => {
  const input = { docId: "d1", table: "Tasks", rows: [ { Name: "Write", Status: "Done" } ], keyColumns: [ "Name" ] };

  test("POST /docs/d1/tables/Tasks/rows: what it sends and what it answers", async () => {
    const out = await upsertRows(input as any, ctx());
    expect(out).toEqual({ requestId: "q1", addedRowIds: [] } as any);
    fits(out, upsertRowsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/docs/d1/tables/Tasks/rows");
    expect(req.body).toEqual({ rows: [ { cells: [ { column: "Name", value: "Write" }, { column: "Status", value: "Done" } ] } ], keyColumns: [ "Name" ] });
  });
});

describe("coda/delete-row@1", () => {
  const input = { docId: "d1", table: "Tasks", rowId: "i-1" };

  test("DELETE /docs/d1/tables/Tasks/rows/i-1: what it sends and what it answers", async () => {
    const out = await deleteRow(input as any, ctx());
    expect(out).toEqual({ requestId: "q2" } as any);
    fits(out, deleteRowContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/docs/d1/tables/Tasks/rows/i-1");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listRows, { docId: "d1", table: "Tasks", query: "\"Status\":\"Open\"" }, listRowsContract, "/docs/d1/tables/Tasks/rows"],
  [upsertRows, { docId: "d1", table: "Tasks", rows: [ { Name: "Write", Status: "Done" } ], keyColumns: [ "Name" ] }, upsertRowsContract, "/docs/d1/tables/Tasks/rows"],
  [deleteRow, { docId: "d1", table: "Tasks", rowId: "i-1" }, deleteRowContract, "/docs/d1/tables/Tasks/rows/i-1"],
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
    const e: any = await run(input, ctx({ connections: { coda: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
