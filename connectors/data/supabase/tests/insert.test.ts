// supabase/insert@1 against the fake PostgREST: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { startFakeSupabase } from "../fake/server";
import contract from "../nodes/v1/supabase/insert/insert.contract.json";
import execute from "../nodes/v1/supabase/insert/insert";
import { ctxFor, failure, fitsContract } from "./helpers";

const fake = startFakeSupabase();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const ctx = ctxFor(fake.url);
const fail = (p: Promise<unknown>) => failure(p, contract.errors);
const rows = [{ title: "Read docs" }, { title: "Pay rent", owner: "bob" }];

test("inserts every row in one request and answers how many", async () => {
  const out = await execute({ table: "todos", rows }, ctx());
  expect(out).toEqual({ status: "inserted", count: 2 });
  fitsContract(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r).toMatchObject({ method: "POST", path: "/rest/v1/todos", body: rows });
  expect(r.headers.get("prefer")).toBe("return=minimal");
  expect(r.headers.get("content-type")).toContain("application/json");
  expect(fake.table("todos").map((t) => t.title)).toContain("Pay rent");
});

test("returning answers the rows as stored, ids included", async () => {
  const out = await execute({ table: "todos", rows, returning: true }, ctx());
  expect(fake.requests[0]!.headers.get("prefer")).toBe("return=representation");
  expect(out).toEqual({
    status: "inserted",
    count: 2,
    rows: [
      { id: 4, title: "Read docs", done: false, owner: null },
      { id: 5, title: "Pay rent", done: false, owner: "bob" },
    ],
  });
  fitsContract(out, contract.output);
});

test("a step that started before inserts nothing and answers maybe_inserted", async () => {
  const out = await execute({ table: "todos", rows }, ctx({ stepStarts: 2, attempt: 2 }));
  expect(out).toEqual({ status: "maybe_inserted" });
  fitsContract(out, contract.output);
  expect(fake.requests).toHaveLength(0);
});

test("outside a run (stepStarts null) it inserts", async () => {
  const out = await execute({ table: "todos", rows }, ctx({ stepStarts: null, stepKey: null }));
  expect(out).toMatchObject({ status: "inserted" });
});

describe("errors", () => {
  test("a duplicate key: supabase_refused, and no row of the batch lands", async () => {
    const e = await fail(execute({ table: "todos", rows: [{ id: 9, title: "new" }, { id: 1, title: "dup" }] }, ctx()));
    expect(e.code).toBe("supabase_refused");
    expect(e.message).toContain("duplicate key value violates unique constraint");
    expect(fake.table("todos")).toHaveLength(3);
  });

  test("an unknown column: supabase_refused", async () => {
    const e = await fail(execute({ table: "todos", rows: [{ title: "x", colour: "red" }] }, ctx()));
    expect(e).toMatchObject({ code: "supabase_refused" });
    expect(e.message).toContain("'colour' column");
  });

  test("an unknown table: supabase_not_found", async () => {
    expect((await fail(execute({ table: "nope", rows }, ctx()))).code).toBe("supabase_not_found");
  });

  test("429: supabase_rate_limited", async () => {
    fake.script({ path: "/rest/v1/todos", status: 429 });
    expect((await fail(execute({ table: "todos", rows }, ctx()))).code).toBe("supabase_rate_limited");
  });

  test("a 5xx: supabase_unreachable, the rows may have been inserted", async () => {
    fake.script({ path: "/rest/v1/todos", status: 500, body: { message: "boom" } });
    const e = await fail(execute({ table: "todos", rows }, ctx()));
    expect(e.code).toBe("supabase_unreachable");
    expect(e.message).toContain("may have");
  });

  test("a dropped connection: supabase_unreachable", async () => {
    fake.script({ path: "/rest/v1/todos", drop: true });
    expect((await fail(execute({ table: "todos", rows }, ctx()))).code).toBe("supabase_unreachable");
  });
});
