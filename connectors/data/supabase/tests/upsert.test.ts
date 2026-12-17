// supabase/upsert@1 against the fake PostgREST: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { startFakeSupabase } from "../fake/server";
import contract from "../nodes/v1/supabase/upsert/upsert.contract.json";
import execute from "../nodes/v1/supabase/upsert/upsert";
import { ctxFor, failure, fitsContract } from "./helpers";

const fake = startFakeSupabase();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const ctx = ctxFor(fake.url);
const fail = (p: Promise<unknown>) => failure(p, contract.errors);
const rows = [
  { id: 1, title: "Buy oat milk", done: true },
  { id: 7, title: "New one" },
];

test("updates the rows whose key exists and inserts the others, in one request", async () => {
  const out = await execute({ table: "todos", rows }, ctx());
  expect(out).toEqual({ count: 2 });
  fitsContract(out, contract.output);
  const r = fake.requests[0]!;
  expect(r).toMatchObject({ method: "POST", path: "/rest/v1/todos", body: rows });
  expect(r.headers.get("prefer")).toBe("resolution=merge-duplicates,return=minimal");
  expect(r.query.has("on_conflict")).toBe(false);
  expect(fake.table("todos")).toContainEqual({ id: 1, title: "Buy oat milk", done: true, owner: "ada" });
  expect(fake.table("todos")).toContainEqual({ id: 7, title: "New one", done: false, owner: null });
});

test("onConflict goes as on_conflict, returning answers the rows as stored", async () => {
  const out = await execute({ table: "todos", rows: [rows[0]!], onConflict: "id", returning: true }, ctx());
  const r = fake.requests[0]!;
  expect(r.query.get("on_conflict")).toBe("id");
  expect(r.headers.get("prefer")).toBe("resolution=merge-duplicates,return=representation");
  expect(out).toEqual({ count: 1, rows: [{ id: 1, title: "Buy oat milk", done: true, owner: "ada" }] });
  fitsContract(out, contract.output);
});

test("a replayed step writes again and leaves the same table", async () => {
  await execute({ table: "todos", rows }, ctx());
  const once = structuredClone(fake.table("todos"));
  expect(await execute({ table: "todos", rows }, ctx({ stepStarts: 2, attempt: 2 }))).toEqual({ count: 2 });
  expect(fake.requests).toHaveLength(2);
  expect(fake.table("todos")).toEqual(once);
});

describe("errors", () => {
  test("onConflict on columns with no unique constraint: supabase_refused", async () => {
    const e = await fail(execute({ table: "todos", rows, onConflict: "title" }, ctx()));
    expect(e.code).toBe("supabase_refused");
    expect(e.message).toContain("no unique or exclusion constraint");
  });

  test("an unknown table: supabase_not_found", async () => {
    expect((await fail(execute({ table: "nope", rows }, ctx()))).code).toBe("supabase_not_found");
  });

  test("429: supabase_rate_limited", async () => {
    fake.script({ path: "/rest/v1/todos", status: 429 });
    expect((await fail(execute({ table: "todos", rows }, ctx()))).code).toBe("supabase_rate_limited");
  });

  test("a 5xx: supabase_unreachable", async () => {
    fake.script({ path: "/rest/v1/todos", status: 502 });
    expect((await fail(execute({ table: "todos", rows }, ctx()))).code).toBe("supabase_unreachable");
  });
});
