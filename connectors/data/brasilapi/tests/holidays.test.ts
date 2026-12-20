// brasilapi/holidays@1 against the fake BrasilAPI.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { startFakeBrasilApi } from "../fake/server";
import contract from "../nodes/v1/brasilapi/holidays/holidays.contract.json";
import execute from "../nodes/v1/brasilapi/holidays/holidays";
import { ctxFor, failure, fitsSchema } from "./helpers";

const fake = startFakeBrasilApi();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());
const ctx = () => ctxFor(fake.url);

test("the year's national holidays, in one GET", async () => {
  const out = await execute({ year: 2026 }, ctx());
  expect(out.year).toBe(2026);
  expect(out.holidays[0]).toEqual({ date: "2026-01-01", name: "Confraternização mundial", type: "national" });
  expect(out.holidays.map((h) => h.date)).toEqual(["2026-01-01", "2026-04-21", "2026-12-25"]);
  fitsSchema(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  expect(fake.requests[0]).toMatchObject({ method: "GET", path: "/api/feriados/v1/2026" });
});

test("the range's ends are taken", async () => {
  expect((await execute({ year: 1900 }, ctx())).year).toBe(1900);
  expect((await execute({ year: 2199 }, ctx())).year).toBe(2199);
});

describe("errors", () => {
  test("a year outside 1900..2199 or not whole: invalid_input, nothing sent", async () => {
    for (const year of [1899, 2200, 2026.5, Number.NaN])
      expect((await failure(execute({ year }, ctx()), contract)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("BrasilAPI's 404 for a year it does not cover: invalid_input, in its words", async () => {
    fake.script({ path: "/api/feriados/v1/*", status: 404, body: { message: "Ano fora do intervalo suportado.", type: "feriados_range_error" } });
    expect(await failure(execute({ year: 2026 }, ctx()), contract)).toMatchObject({ code: "invalid_input", message: "Ano fora do intervalo suportado." });
  });

  test("429: rate_limited", async () => {
    fake.script({ path: "/api/feriados/v1/*", status: 429 });
    expect((await failure(execute({ year: 2026 }, ctx()), contract)).code).toBe("rate_limited");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/api/feriados/v1/*", status: 504 });
    expect((await failure(execute({ year: 2026 }, ctx()), contract)).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute({ year: 2026 }, ctxFor("http://127.0.0.1:9")), contract)).code).toBe("upstream_unavailable");
  });
});
