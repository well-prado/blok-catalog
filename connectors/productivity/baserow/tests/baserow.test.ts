// The baserow nodes against the fake Baserow: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listRows from "../nodes/v1/baserow/list-rows/list-rows";
import listRowsContract from "../nodes/v1/baserow/list-rows/list-rows.contract.json";
import createRow from "../nodes/v1/baserow/create-row/create-row";
import createRowContract from "../nodes/v1/baserow/create-row/create-row.contract.json";
import updateRow from "../nodes/v1/baserow/update-row/update-row";
import updateRowContract from "../nodes/v1/baserow/update-row/update-row.contract.json";
import deleteRow from "../nodes/v1/baserow/delete-row/delete-row";
import deleteRowContract from "../nodes/v1/baserow/delete-row/delete-row.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-baserow-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { baserow: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("baserow/list-rows@1", () => {
  const input = { tableId: 7, filters: { filter__Name__equal: "Ada" } };

  test("GET /api/database/rows/table/7/: what it sends and what it answers", async () => {
    const out = await listRows(input as any, ctx());
    expect(out).toEqual({ rows: [ { id: 1, order: "1.00", Name: "Ada" } ], total: 1, more: false } as any);
    fits(out, listRowsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/database/rows/table/7/");
    expect(Object.fromEntries(req.query)).toEqual({ filter__Name__equal: "Ada", user_field_names: "true", page: "1", size: "100" });
  });
});

describe("baserow/create-row@1", () => {
  const input = { tableId: 7, fields: { Name: "Ada" } };

  test("POST /api/database/rows/table/7/: what it sends and what it answers", async () => {
    const out = await createRow(input as any, ctx());
    expect(out).toEqual({ status: "created", id: 1, row: { id: 1, order: "1.00", Name: "Ada" } } as any);
    fits(out, createRowContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/database/rows/table/7/");
    expect(Object.fromEntries(req.query)).toEqual({ user_field_names: "true" });
    expect(req.body).toEqual({ Name: "Ada" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createRow(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createRowContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("baserow/update-row@1", () => {
  const input = { tableId: 7, rowId: 1, fields: { Name: "Ada" } };

  test("PATCH /api/database/rows/table/7/1/: what it sends and what it answers", async () => {
    const out = await updateRow(input as any, ctx());
    expect(out).toEqual({ row: { id: 1, order: "1.00", Name: "Ada" } } as any);
    fits(out, updateRowContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/api/database/rows/table/7/1/");
    expect(Object.fromEntries(req.query)).toEqual({ user_field_names: "true" });
    expect(req.body).toEqual({ Name: "Ada" });
  });
});

describe("baserow/delete-row@1", () => {
  const input = { tableId: 7, rowId: 1 };

  test("DELETE /api/database/rows/table/7/1/: what it sends and what it answers", async () => {
    const out = await deleteRow(input as any, ctx());
    expect(out).toEqual({ id: 1 } as any);
    fits(out, deleteRowContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/api/database/rows/table/7/1/");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listRows, { tableId: 7, filters: { filter__Name__equal: "Ada" } }, listRowsContract, "/api/database/rows/table/7/"],
  [createRow, { tableId: 7, fields: { Name: "Ada" } }, createRowContract, "/api/database/rows/table/7/"],
  [updateRow, { tableId: 7, rowId: 1, fields: { Name: "Ada" } }, updateRowContract, "/api/database/rows/table/7/1/"],
  [deleteRow, { tableId: 7, rowId: 1 }, deleteRowContract, "/api/database/rows/table/7/1/"],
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

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { baserow: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
