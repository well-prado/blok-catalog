// mapbox/geocode@1 against the fake Geocoding API v6: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_TOKEN, PAULISTA, startFakeMapbox } from "../fake/server";
import contract from "../nodes/v1/mapbox/geocode/geocode.contract.json";
import execute from "../nodes/v1/mapbox/geocode/geocode";
import { failure, fits } from "./contract";

const fake = startFakeMapbox();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ mapbox: { accessToken: FAKE_TOKEN, apiBase: fake.url, ...over } });
const ctx = (connections: any = conn()) => ({ stepKey: "run_1:geo", attempt: 1, stepStarts: 1, connections });
const FORWARD = "/search/geocode/v6/forward";

test("an address: one GET forward with q, limit 1, language, country and token; the first feature as geo/geocode@1", async () => {
  const out = await execute({ address: " Av. Paulista 1578 ", language: "pt", country: "BR" }, ctx());
  expect(out).toEqual({
    lat: PAULISTA.lat,
    lng: PAULISTA.lng,
    formatted: "Avenida Paulista 1578, Bela Vista, São Paulo - São Paulo, 01310-200, Brazil",
    components: {
      streetNumber: "1578",
      route: "Avenida Paulista",
      neighborhood: "Bela Vista",
      city: "São Paulo",
      state: "São Paulo",
      stateCode: "SP",
      postalCode: "01310-200",
      country: "Brazil",
      countryCode: "BR",
    },
  });
  fits(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect([r.method, r.path]).toEqual(["GET", FORWARD]);
  expect(Object.fromEntries(r.query)).toEqual({ q: "Av. Paulista 1578", limit: "1", language: "pt", country: "br", access_token: FAKE_TOKEN });
});

test("lat and lng: GET reverse with longitude and latitude", async () => {
  const out = await execute({ lat: PAULISTA.lat, lng: PAULISTA.lng }, ctx());
  expect(out.components.postalCode).toBe("01310-200");
  const r = fake.requests[0]!;
  expect(r.path).toBe("/search/geocode/v6/reverse");
  expect(Object.fromEntries(r.query)).toEqual({ longitude: String(PAULISTA.lng), latitude: String(PAULISTA.lat), limit: "1", access_token: FAKE_TOKEN });
});

test("a feature without full_address is formatted from name and place_formatted", async () => {
  fake.script({
    path: FORWARD,
    body: { type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Point", coordinates: [-46.6, -23.5] }, properties: { name: "São Paulo", place_formatted: "São Paulo, Brazil", context: { country: { name: "Brazil", country_code: "br" } } } }] },
  });
  expect(await execute({ address: "São Paulo" }, ctx())).toEqual({
    lat: -23.5,
    lng: -46.6,
    formatted: "São Paulo, São Paulo, Brazil",
    components: { country: "Brazil", countryCode: "BR" },
  });
});

test("both or neither of address and point: invalid_input, nothing sent", async () => {
  for (const input of [{}, { address: "x", lat: 1, lng: 2 }, { lng: 1 }]) {
    expect((await failure(execute(input, ctx()), contract, FAKE_TOKEN)).code).toBe("invalid_input");
  }
  expect(fake.requests).toHaveLength(0);
});

test("no accessToken in the connection: a configuration error, nothing sent", async () => {
  const e: any = await execute({ address: "x" }, ctx({ mapbox: { apiBase: fake.url } })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("no feature: not_found", async () => {
    expect((await failure(execute({ address: "Atlantis" }, ctx()), contract, FAKE_TOKEN)).code).toBe("not_found");
    expect((await failure(execute({ lat: 0, lng: 0 }, ctx()), contract, FAKE_TOKEN)).code).toBe("not_found");
  });

  test("a wrong token: unauthorized, and the message does not carry it", async () => {
    const e = await failure(execute({ address: "x" }, ctx(conn({ accessToken: "pk.wrong-token" }))), contract, FAKE_TOKEN);
    expect(e).toMatchObject({ code: "unauthorized", message: "Mapbox refused the access token: Not Authorized - Invalid Token" });
    expect(e.message).not.toContain("pk.wrong-token");
  });

  test("403 (a token restricted to other URLs or scopes): forbidden", async () => {
    fake.script({ path: FORWARD, status: 403, body: { message: "Forbidden" } });
    expect((await failure(execute({ address: "x" }, ctx()), contract, FAKE_TOKEN)).code).toBe("forbidden");
  });

  test("422: invalid_input in Mapbox's words", async () => {
    fake.script({ path: FORWARD, status: 422, body: { message: "Query too long - 300/256 characters" } });
    expect(await failure(execute({ address: "x" }, ctx()), contract, FAKE_TOKEN)).toMatchObject({ code: "invalid_input", message: "Query too long - 300/256 characters" });
  });

  test("429: rate_limited", async () => {
    fake.script({ path: FORWARD, status: 429, body: { message: "Too Many Requests" } });
    const e = await failure(execute({ address: "x" }, ctx()), contract, FAKE_TOKEN);
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: FORWARD, status: 502, body: { message: "Bad Gateway" } });
    expect((await failure(execute({ address: "x" }, ctx()), contract, FAKE_TOKEN)).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: FORWARD, drop: true, times: 2 });
    expect((await failure(execute({ address: "x" }, ctx()), contract, FAKE_TOKEN)).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute({ address: "x" }, ctx(conn({ apiBase: "http://127.0.0.1:1" }))), contract, FAKE_TOKEN)).code).toBe("upstream_unavailable");
  });
});
