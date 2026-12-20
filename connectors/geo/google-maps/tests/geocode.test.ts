// google-maps/geocode@1 against the fake Geocoding API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, PAULISTA, startFakeGoogleMaps } from "../fake/server";
import contract from "../nodes/v1/google-maps/geocode/geocode.contract.json";
import execute from "../nodes/v1/google-maps/geocode/geocode";
import { failure, fits } from "./contract";

const fake = startFakeGoogleMaps();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ googleMaps: { apiKey: FAKE_KEY, apiBase: fake.url, ...over } });
const ctx = (connections: any = conn()) => ({ stepKey: "run_1:geo", attempt: 1, stepStarts: 1, connections });
const PATH = "/maps/api/geocode/json";
const scriptStatus = (status: string, error_message?: string) =>
  fake.script({ path: PATH, body: error_message ? { status, results: [], error_message } : { status, results: [] } });

test("an address: one GET with address, region, language and key; the first result as geo/geocode@1", async () => {
  const out = await execute({ address: " Av. Paulista, 1578 ", region: "BR", language: "pt-BR" }, ctx());
  expect(out).toEqual({
    lat: PAULISTA.lat,
    lng: PAULISTA.lng,
    formatted: "Av. Paulista, 1578 - Bela Vista, São Paulo - SP, 01310-200, Brazil",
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
  expect(r.method).toBe("GET");
  expect(r.path).toBe(PATH);
  expect(Object.fromEntries(r.query)).toEqual({ address: "Av. Paulista, 1578", region: "br", language: "pt-BR", key: FAKE_KEY });
});

test("lat and lng: a reverse lookup with latlng", async () => {
  const out = await execute({ lat: PAULISTA.lat, lng: PAULISTA.lng }, ctx());
  expect(out.components.city).toBe("São Paulo");
  expect(Object.fromEntries(fake.requests[0]!.query)).toEqual({ latlng: "-23.5613,-46.6565", key: FAKE_KEY });
});

test("both or neither of address and point: invalid_input, nothing sent", async () => {
  for (const input of [{}, { address: "x", lat: 1, lng: 2 }, { lat: 1 }, { address: "  " }]) {
    expect((await failure(execute(input, ctx()), contract, FAKE_KEY)).code).toBe("invalid_input");
  }
  expect(fake.requests).toHaveLength(0);
});

test("no apiKey in the connection: a configuration error, nothing sent", async () => {
  const e: any = await execute({ address: "x" }, ctx({ googleMaps: { apiBase: fake.url } })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("ZERO_RESULTS: not_found", async () => {
    expect((await failure(execute({ address: "Atlantis" }, ctx()), contract, FAKE_KEY)).code).toBe("not_found");
  });

  test("a wrong key (REQUEST_DENIED, key invalid): unauthorized, and the message does not carry it", async () => {
    const e = await failure(execute({ address: "x" }, ctx(conn({ apiKey: "wrong-maps-key" }))), contract, FAKE_KEY);
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong-maps-key");
  });

  test("REQUEST_DENIED for an API not enabled: forbidden", async () => {
    scriptStatus("REQUEST_DENIED", "This API project is not authorized to use this API.");
    const e = await failure(execute({ address: "x" }, ctx()), contract, FAKE_KEY);
    expect(e).toMatchObject({ code: "forbidden", message: "This API project is not authorized to use this API." });
  });

  test("an answer that echoes the key never passes it on", async () => {
    scriptStatus("REQUEST_DENIED", `API key ${FAKE_KEY} is invalid`);
    expect((await failure(execute({ address: "x" }, ctx()), contract, FAKE_KEY)).code).toBe("unauthorized");
  });

  test("OVER_DAILY_LIMIT: quota_exceeded", async () => {
    scriptStatus("OVER_DAILY_LIMIT", "You have exceeded your daily request quota for this API.");
    expect((await failure(execute({ address: "x" }, ctx()), contract, FAKE_KEY)).code).toBe("quota_exceeded");
  });

  test("OVER_QUERY_LIMIT: rate_limited", async () => {
    scriptStatus("OVER_QUERY_LIMIT", "You have exceeded your rate-limit for this API.");
    const e = await failure(execute({ address: "x" }, ctx()), contract, FAKE_KEY);
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after");
  });

  test("INVALID_REQUEST: invalid_input", async () => {
    scriptStatus("INVALID_REQUEST", "Invalid request.");
    expect((await failure(execute({ address: "x" }, ctx()), contract, FAKE_KEY)).code).toBe("invalid_input");
  });

  test("UNKNOWN_ERROR and a 5xx: upstream_unavailable", async () => {
    scriptStatus("UNKNOWN_ERROR");
    expect((await failure(execute({ address: "x" }, ctx()), contract, FAKE_KEY)).code).toBe("upstream_unavailable");
    fake.script({ path: PATH, status: 503 });
    expect((await failure(execute({ address: "x" }, ctx()), contract, FAKE_KEY)).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: PATH, drop: true, times: 2 });
    expect((await failure(execute({ address: "x" }, ctx()), contract, FAKE_KEY)).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable, and the message does not carry the key", async () => {
    const e = await failure(execute({ address: "x" }, ctx(conn({ apiBase: "http://127.0.0.1:1" }))), contract, FAKE_KEY);
    expect(e.code).toBe("upstream_unavailable");
  });
});
