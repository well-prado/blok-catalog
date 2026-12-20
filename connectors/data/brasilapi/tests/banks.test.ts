// brasilapi/banks@1 against the fake BrasilAPI.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { startFakeBrasilApi } from "../fake/server";
import contract from "../nodes/v1/brasilapi/banks/banks.contract.json";
import execute from "../nodes/v1/brasilapi/banks/banks";
import { ctxFor, failure, fitsSchema } from "./helpers";

const fake = startFakeBrasilApi();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const ctx = () => ctxFor(fake.url);

test("lists code, ISPB and names; an institution without a COMPE code has code null", async () => {
  const out = await execute({}, ctx());
  expect(out.banks).toEqual([
    { code: 1, ispb: "00000000", name: "BCO DO BRASIL S.A.", fullName: "Banco do Brasil S.A." },
    { code: 70, ispb: "00000208", name: "BRB - BCO DE BRASILIA S.A.", fullName: "BRB - BANCO DE BRASILIA S.A." },
    { code: null, ispb: "00038121", name: "Selic", fullName: "Banco Central do Brasil - Selic" },
  ]);
  fitsSchema(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  expect(fake.requests[0]).toMatchObject({ method: "GET", path: "/api/banks/v1" });
});

test("entries without an ISPB or a name are left out", async () => {
  fake.script({ path: "/api/banks/v1", body: [{ code: 1, ispb: "00000000", name: "BB" }, { code: 2, ispb: null, name: "?" }, { ispb: "1" }] });
  expect((await execute({}, ctx())).banks).toEqual([{ code: 1, ispb: "00000000", name: "BB", fullName: null }]);
});

describe("errors", () => {
  test("429: rate_limited", async () => {
    fake.script({ path: "/api/banks/v1", status: 429 });
    expect((await failure(execute({}, ctx()), contract)).code).toBe("rate_limited");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/api/banks/v1", status: 500, body: { message: "Internal error" } });
    expect((await failure(execute({}, ctx()), contract)).code).toBe("upstream_unavailable");
  });

  test("a body that is not a list: upstream_unavailable", async () => {
    fake.script({ path: "/api/banks/v1", body: { banks: [] } });
    expect((await failure(execute({}, ctx()), contract)).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute({}, ctxFor("http://127.0.0.1:9")), contract)).code).toBe("upstream_unavailable");
  });
});
