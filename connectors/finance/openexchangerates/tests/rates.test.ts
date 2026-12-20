// openexchangerates/rates@1 against the fake API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_APP_ID, FAKE_TIMESTAMP, startFakeOxr } from "../fake/server";
import contract from "../nodes/v1/openexchangerates/rates/rates.contract.json";
import execute, { plain, rawRates } from "../nodes/v1/openexchangerates/rates/rates";
import { failure, fits } from "./contract";

const fake = startFakeOxr();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ openexchangerates: { appId: FAKE_APP_ID, apiBase: fake.url, ...over } });
const ctx = (connections: any = conn()) => ({ stepKey: "run_1:fx", attempt: 1, stepStarts: 1, connections });
const PATH = "/api/latest.json";

test("one GET with the App ID in the Authorization header, never the URL; every rate a decimal string as written", async () => {
  const out = await execute({}, ctx());
  expect(out).toEqual({
    base: "USD",
    timestamp: FAKE_TIMESTAMP,
    date: "2025-12-20T09:00:00.000Z",
    rates: [
      { currency: "BRL", rate: "5.432109" },
      { currency: "BTC", rate: "0.000010234" },
      { currency: "EUR", rate: "0.91" },
      { currency: "JPY", rate: "157.3" },
      { currency: "USD", rate: "1" },
    ],
  });
  fits(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect([r.method, r.path, [...r.query.keys()]]).toEqual(["GET", PATH, []]);
  expect(r.headers.get("authorization")).toBe(`Token ${FAKE_APP_ID}`);
});

test("one symbol: only it is asked for, and rate holds it alone", async () => {
  const out = await execute({ symbols: ["brl"] }, ctx());
  expect(out).toMatchObject({ rates: [{ currency: "BRL", rate: "5.432109" }], rate: "5.432109" });
  expect(fake.requests[0]!.query.get("symbols")).toBe("BRL");
});

test("several symbols are joined once each; no single rate", async () => {
  const out = await execute({ symbols: ["EUR", "BRL", "EUR"] }, ctx());
  expect(out.rates.map((r) => r.currency)).toEqual(["BRL", "EUR"]);
  expect(out.rate).toBeUndefined();
  expect(fake.requests[0]!.query.get("symbols")).toBe("EUR,BRL");
});

test("a rate keeps digits a float would lose", async () => {
  const text = '{"timestamp": 1766221200, "base": "USD", "rates": {"BRL": 5.12345678901234567890}}';
  const raw = rawRates(text);
  expect(raw).toEqual([{ currency: "BRL", rate: "5.12345678901234567890" }]);
});

test("plain: exponents and leading zeros", () => {
  expect(plain("1.6e-5")).toBe("0.000016");
  expect(plain("1.25E2")).toBe("125");
  expect(plain("12E+3")).toBe("12000");
  expect(plain("007.50")).toBe("7.50");
  expect(plain("0.000016")).toBe("0.000016");
});

test("refused before sending: a base or symbol that is not a 3-letter code", async () => {
  for (const input of [{ base: "US" }, { symbols: ["BRL", "R$"] }])
    expect((await failure(execute(input, ctx()), contract, FAKE_APP_ID)).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

test("a symbol Open Exchange Rates does not have: invalid_input", async () => {
  expect((await failure(execute({ symbols: ["XYZ"] }, ctx()), contract, FAKE_APP_ID)).code).toBe("invalid_input");
});

test("no appId in the connection: a configuration error, nothing sent", async () => {
  const e: any = await execute({}, ctx({ openexchangerates: { apiBase: fake.url } })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("a wrong App ID (401 invalid_app_id): unauthorized, and the message does not carry it", async () => {
    const e = await failure(execute({}, ctx(conn({ appId: "wrong-oxr-app-id" }))), contract, FAKE_APP_ID);
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong-oxr-app-id");
  });

  test("another base on a free plan (not_allowed): forbidden", async () => {
    const e = await failure(execute({ base: "EUR" }, ctx()), contract, FAKE_APP_ID);
    expect(e.code).toBe("forbidden");
    expect(fake.requests[0]!.query.get("base")).toBe("EUR");
  });

  test("access_restricted (the plan's requests used up): quota_exceeded", async () => {
    fake.script({ path: PATH, status: 429, body: { error: true, status: 429, message: "access_restricted", description: "Access restricted for repeated over-use." } });
    expect((await failure(execute({}, ctx()), contract, FAKE_APP_ID)).code).toBe("quota_exceeded");
  });

  test("invalid_base: invalid_input", async () => {
    fake.script({ path: PATH, status: 400, body: { error: true, status: 400, message: "invalid_base", description: "Client requested rates for an unsupported base currency." } });
    expect((await failure(execute({ base: "USD" }, ctx()), contract, FAKE_APP_ID)).code).toBe("invalid_input");
  });

  test("a bare 429: rate_limited, with Retry-After", async () => {
    fake.script({ path: PATH, status: 429 });
    const e = await failure(execute({}, ctx()), contract, FAKE_APP_ID);
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: PATH, status: 502 });
    expect((await failure(execute({}, ctx()), contract, FAKE_APP_ID)).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: PATH, drop: true, times: 2 });
    expect((await failure(execute({}, ctx()), contract, FAKE_APP_ID)).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute({}, ctx(conn({ apiBase: "http://127.0.0.1:1" }))), contract, FAKE_APP_ID)).code).toBe("upstream_unavailable");
  });
});
