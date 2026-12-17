// supabase/select@1 against the fake PostgREST: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, startFakeSupabase } from "../fake/server";
import contract from "../nodes/v1/supabase/select/select.contract.json";
import execute from "../nodes/v1/supabase/select/select";
import { ctxFor, failure, fitsContract } from "./helpers";

const fake = startFakeSupabase();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const ctx = ctxFor(fake.url);
const fail = (p: Promise<unknown>, secret?: string) => failure(p, contract.errors, secret);

test("reads every row, with the key in the apikey and bearer headers", async () => {
  const out = await execute({ table: "todos" }, ctx());
  expect(out.rows).toHaveLength(3);
  fitsContract(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r).toMatchObject({ method: "GET", path: "/rest/v1/todos" });
  expect(r.query.get("select")).toBe("*");
  expect(r.headers.get("apikey")).toBe(FAKE_KEY);
  expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
});

test("filters, select, order and limit go to PostgREST as its own query parameters", async () => {
  const out = await execute(
    { table: "todos", select: "id,title", filters: ["done=eq.false", "id=gte.1"], order: "id.desc", limit: 1 },
    ctx(),
  );
  expect(out).toEqual({ rows: [{ id: 3, title: "Ship it" }] });
  const q = fake.requests[0]!.query;
  expect([...q]).toEqual([
    ["select", "id,title"],
    ["done", "eq.false"],
    ["id", "gte.1"],
    ["order", "id.desc"],
    ["limit", "1"],
  ]);
});

test("a filter value with & and spaces arrives whole", async () => {
  const out = await execute({ table: "todos", filters: ["title=eq.Buy milk & eggs"] }, ctx());
  expect(out.rows).toEqual([{ id: 1, title: "Buy milk & eggs", done: false, owner: "ada" }]);
});

test("the same column twice is two filters (a range)", async () => {
  const out = await execute({ table: "todos", select: "id", filters: ["id=gt.1", "id=lt.3"] }, ctx());
  expect(out.rows).toEqual([{ id: 2 }]);
});

test("the filters pattern takes PostgREST operators and refuses a pair without =", () => {
  const re = new RegExp(contract.input.properties.filters.items.pattern);
  for (const ok of ["done=eq.false", "id=in.(1,2)", "or=(id.eq.1,id.eq.2)", "title=eq.a=b"]) expect(re.test(ok)).toBe(true);
  for (const bad of ["done", "=eq.1", "done="]) expect(re.test(bad)).toBe(false);
});

test("no serviceKey in the connection: a configuration error, nothing sent", async () => {
  const e: any = await execute({ table: "todos" }, ctx({ connections: { supabase: { url: fake.url } } })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("an unknown table: supabase_not_found, in PostgREST's words", async () => {
    const e = await fail(execute({ table: "nope" }, ctx()));
    expect(e.code).toBe("supabase_not_found");
    expect(e.message).toContain("Could not find the table 'public.nope'");
  });

  test("a filter PostgREST cannot parse: supabase_refused", async () => {
    const e = await fail(execute({ table: "todos", filters: ["id=equals.1"] }, ctx()));
    expect(e.code).toBe("supabase_refused");
    expect(e.message).toContain("failed to parse filter");
  });

  test("a wrong key: supabase_refused, and the message does not carry it", async () => {
    const wrong = { supabase: { url: fake.url, serviceKey: "wrong-key-123" } };
    const e = await fail(execute({ table: "todos" }, ctx({ connections: wrong })), "wrong-key-123");
    expect(e).toMatchObject({ code: "supabase_refused" });
    expect(e.message).toContain("Invalid API key");
  });

  test("429: supabase_rate_limited", async () => {
    fake.script({ path: "/rest/v1/todos", status: 429, body: { message: "Too many requests" } });
    const e = await fail(execute({ table: "todos" }, ctx()));
    expect(e.code).toBe("supabase_rate_limited");
  });

  test("a 5xx: supabase_unreachable", async () => {
    fake.script({ path: "/rest/v1/todos", status: 503, body: { message: "upstream connect error" } });
    expect((await fail(execute({ table: "todos" }, ctx()))).code).toBe("supabase_unreachable");
  });

  test("a dropped connection: supabase_unreachable", async () => {
    fake.script({ path: "/rest/v1/todos", drop: true, times: 2 }); // Bun's fetch may resend a GET once
    expect((await fail(execute({ table: "todos" }, ctx()))).code).toBe("supabase_unreachable");
  });

  test("nothing listening: supabase_unreachable", async () => {
    const down = { supabase: { url: "http://127.0.0.1:1", serviceKey: FAKE_KEY } };
    expect((await fail(execute({ table: "todos" }, ctx({ connections: down })))).code).toBe("supabase_unreachable");
  });
});
