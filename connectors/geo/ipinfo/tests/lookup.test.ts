// ipinfo/lookup@1 against the fake IPinfo API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, startFakeIpinfo } from "../fake/server";
import contract from "../nodes/v1/ipinfo/lookup/lookup.contract.json";
import execute from "../nodes/v1/ipinfo/lookup/lookup";
import { failure, fits } from "./contract";

const fake = startFakeIpinfo();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ ipinfo: { token: FAKE_TOKEN, apiBase: fake.url, ...over } });
const ctx = (connections: any = conn()) => ({ stepKey: "run_1:ip", attempt: 1, stepStarts: 1, connections });

test("one GET /{ip} with the token in the Authorization header; the place, with loc split into lat and lng", async () => {
  const out = await execute({ ip: "8.8.8.8" }, ctx());
  expect(out).toEqual({
    ip: "8.8.8.8",
    bogon: false,
    hostname: "dns.google",
    city: "Mountain View",
    region: "California",
    country: "US",
    postal: "94043",
    loc: "37.4056,-122.0775",
    lat: 37.4056,
    lng: -122.0775,
    org: "AS15169 Google LLC",
    timezone: "America/Los_Angeles",
  });
  fits(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect([r.method, r.path, [...r.query.keys()].length]).toEqual(["GET", "/8.8.8.8", 0]);
  expect(r.headers.get("authorization")).toBe(`Bearer ${FAKE_TOKEN}`);
});

test("an IPv6 address", async () => {
  const out = await execute({ ip: "2804:14c::1" }, ctx());
  expect(out).toMatchObject({ country: "BR", city: "São Paulo", timezone: "America/Sao_Paulo", lat: -23.5475 });
  expect(fake.requests[0]!.path).toBe("/2804%3A14c%3A%3A1");
});

test("a private address: bogon true and nothing else", async () => {
  const out = await execute({ ip: "10.1.2.3" }, ctx());
  expect(out).toEqual({ ip: "10.1.2.3", bogon: true });
  fits(out, contract.output);
});

test("not an IP address: invalid_input, nothing sent", async () => {
  for (const ip of ["", "example.com", "300.1.1.1", "../me"])
    expect((await failure(execute({ ip }, ctx()), contract, FAKE_TOKEN)).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

test("no token in the connection: a configuration error, nothing sent", async () => {
  const e: any = await execute({ ip: "8.8.8.8" }, ctx({ ipinfo: { apiBase: fake.url } })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("a wrong token (403 Unknown token): unauthorized, and the message does not carry it", async () => {
    const e = await failure(execute({ ip: "8.8.8.8" }, ctx(conn({ token: "wrong-ipinfo-token" }))), contract, FAKE_TOKEN);
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong-ipinfo-token");
  });

  test("401: unauthorized", async () => {
    fake.script({ path: "/*", status: 401, body: { status: 401, error: { title: "Unauthorized", message: "Missing token" } } });
    expect((await failure(execute({ ip: "8.8.8.8" }, ctx()), contract, FAKE_TOKEN)).code).toBe("unauthorized");
  });

  test("403 for a field the plan lacks: forbidden", async () => {
    fake.script({ path: "/*", status: 403, body: { status: 403, error: { title: "Access denied", message: "This endpoint is not available on your plan" } } });
    expect((await failure(execute({ ip: "8.8.8.8" }, ctx()), contract, FAKE_TOKEN)).code).toBe("forbidden");
  });

  test("404 Wrong ip: invalid_input", async () => {
    fake.script({ path: "/*", status: 404, body: { status: 404, error: { title: "Wrong ip", message: "Please provide a valid IP address" } } });
    expect(await failure(execute({ ip: "8.8.8.8" }, ctx()), contract, FAKE_TOKEN)).toMatchObject({ code: "invalid_input", message: "Wrong ip: Please provide a valid IP address" });
  });

  test("429 for the monthly limit: quota_exceeded", async () => {
    fake.script({ path: "/*", status: 429, body: { status: 429, error: { title: "Rate limit exceeded", message: "You've hit the monthly limit of requests. Upgrade to a paid plan." } } });
    expect((await failure(execute({ ip: "8.8.8.8" }, ctx()), contract, FAKE_TOKEN)).code).toBe("quota_exceeded");
  });

  test("429 otherwise: rate_limited, with Retry-After", async () => {
    fake.script({ path: "/*", status: 429, body: { status: 429, error: { title: "Rate limit exceeded", message: "Too many requests" } } });
    const e = await failure(execute({ ip: "8.8.8.8" }, ctx()), contract, FAKE_TOKEN);
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: "/*", status: 500 });
    expect((await failure(execute({ ip: "8.8.8.8" }, ctx()), contract, FAKE_TOKEN)).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/*", drop: true, times: 2 });
    expect((await failure(execute({ ip: "8.8.8.8" }, ctx()), contract, FAKE_TOKEN)).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute({ ip: "8.8.8.8" }, ctx(conn({ apiBase: "http://127.0.0.1:1" }))), contract, FAKE_TOKEN)).code).toBe("upstream_unavailable");
  });
});
