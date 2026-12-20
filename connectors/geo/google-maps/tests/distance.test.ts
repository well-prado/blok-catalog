// google-maps/distance@1 against the fake Routes API computeRouteMatrix.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, startFakeGoogleMaps } from "../fake/server";
import contract from "../nodes/v1/google-maps/distance/distance.contract.json";
import execute, { FIELD_MASK } from "../nodes/v1/google-maps/distance/distance";
import { failure, fits } from "./contract";

const fake = startFakeGoogleMaps();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = (over: Record<string, unknown> = {}) => ({ googleMaps: { apiKey: FAKE_KEY, apiBase: fake.url, ...over } });
const ctx = (connections: any = conn()) => ({ stepKey: "run_1:d", attempt: 1, stepStarts: 1, connections });
const PATH = "/distanceMatrix/v2:computeRouteMatrix";
const input = { origins: [{ address: "Av. Paulista, 1578" }, { lat: -23.5, lng: -46.6 }], destinations: [{ address: "Ibirapuera" }] };

test("one POST with the key in a header and a field mask; integer metres and seconds, sorted", async () => {
  const out = await execute(input, ctx());
  expect(out).toEqual({
    elements: [
      { origin: 0, destination: 0, status: "ok", distanceMeters: 1000, durationSeconds: 120 },
      { origin: 1, destination: 0, status: "ok", distanceMeters: 2000, durationSeconds: 240 },
    ],
  });
  fits(out, contract.output);
  expect(fake.requests).toHaveLength(1);
  const r = fake.requests[0]!;
  expect(r.method).toBe("POST");
  expect(r.path).toBe(PATH);
  expect([...r.query.keys()]).toEqual([]); // the key is never in the URL
  expect(r.headers.get("x-goog-api-key")).toBe(FAKE_KEY);
  expect(r.headers.get("x-goog-fieldmask")).toBe(FIELD_MASK);
  expect(r.body).toEqual({
    origins: [
      { waypoint: { address: "Av. Paulista, 1578" } },
      { waypoint: { location: { latLng: { latitude: -23.5, longitude: -46.6 } } } },
    ],
    destinations: [{ waypoint: { address: "Ibirapuera" } }],
    travelMode: "DRIVE",
    routingPreference: "TRAFFIC_UNAWARE",
  });
});

test("WALK sends no routingPreference; trafficAware on DRIVE sends TRAFFIC_AWARE", async () => {
  await execute({ ...input, travelMode: "WALK", language: "pt-BR" }, ctx());
  expect(fake.requests[0]!.body).toMatchObject({ travelMode: "WALK", languageCode: "pt-BR" });
  expect(fake.requests[0]!.body.routingPreference).toBeUndefined();
  await execute({ ...input, trafficAware: true }, ctx());
  expect(fake.requests[1]!.body.routingPreference).toBe("TRAFFIC_AWARE");
});

test("a destination with no route: status no_route, the others still answered", async () => {
  const out = await execute({ origins: [{ address: "a" }], destinations: [{ address: "b" }, { address: "Atlantis" }] }, ctx());
  expect(out.elements).toEqual([
    { origin: 0, destination: 0, status: "ok", distanceMeters: 1000, durationSeconds: 120 },
    { origin: 0, destination: 1, status: "no_route" },
  ]);
});

test("an element Google failed: status error with its message; a fractional duration is rounded", async () => {
  fake.script({
    path: PATH,
    body: [
      { originIndex: 0, destinationIndex: 0, status: { code: 3, message: "Waypoint could not be geocoded." } },
      { destinationIndex: 1, status: {}, condition: "ROUTE_EXISTS", distanceMeters: 15, duration: "2.6s" },
    ],
  });
  const out = await execute({ origins: [{ address: "a" }], destinations: [{ address: "?" }, { address: "b" }] }, ctx());
  expect(out.elements).toEqual([
    { origin: 0, destination: 0, status: "error", message: "Waypoint could not be geocoded." },
    { origin: 0, destination: 1, status: "ok", distanceMeters: 15, durationSeconds: 3 },
  ]);
});

test("refused before sending: a place with neither or both, too many places, trafficAware on WALK, TRANSIT over 100 pairs", async () => {
  const many = Array.from({ length: 11 }, () => ({ address: "x" }));
  const bad = [
    { origins: [{}], destinations: [{ address: "b" }] },
    { origins: [{ address: "a", lat: 1, lng: 2 }], destinations: [{ address: "b" }] },
    { origins: Array.from({ length: 26 }, () => ({ address: "x" })), destinations: [{ address: "b" }] },
    { origins: [], destinations: [{ address: "b" }] },
    { ...input, travelMode: "WALK" as const, trafficAware: true },
    { origins: many, destinations: many, travelMode: "TRANSIT" as const },
  ];
  for (const b of bad) expect((await failure(execute(b as any, ctx()), contract, FAKE_KEY)).code).toBe("invalid_input");
  expect(fake.requests).toHaveLength(0);
});

test("no apiKey in the connection: a configuration error, nothing sent", async () => {
  const e: any = await execute(input, ctx({ googleMaps: { apiBase: fake.url } })).catch((e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(e.code).toBeUndefined();
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("a wrong key (400 API_KEY_INVALID): unauthorized, and the message does not carry it", async () => {
    const e = await failure(execute(input, ctx(conn({ apiKey: "wrong-maps-key" }))), contract, FAKE_KEY);
    expect(e.code).toBe("unauthorized");
    expect(e.message).not.toContain("wrong-maps-key");
  });

  test("400 INVALID_ARGUMENT: invalid_input in Google's words", async () => {
    fake.script({ path: PATH, status: 400, body: { error: { code: 400, message: "Invalid travel mode.", status: "INVALID_ARGUMENT" } } });
    expect(await failure(execute(input, ctx()), contract, FAKE_KEY)).toMatchObject({ code: "invalid_input", message: "Invalid travel mode." });
  });

  test("403 PERMISSION_DENIED: forbidden", async () => {
    fake.script({ path: PATH, status: 403, body: { error: { code: 403, message: "Routes API has not been used in project 1.", status: "PERMISSION_DENIED" } } });
    expect((await failure(execute(input, ctx()), contract, FAKE_KEY)).code).toBe("forbidden");
  });

  test("429 RESOURCE_EXHAUSTED: rate_limited, with Retry-After when given", async () => {
    fake.script({ path: PATH, status: 429, body: { error: { code: 429, message: "Quota exceeded.", status: "RESOURCE_EXHAUSTED" } } });
    const e = await failure(execute(input, ctx()), contract, FAKE_KEY);
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after");
  });

  test("a 5xx: upstream_unavailable", async () => {
    fake.script({ path: PATH, status: 503, body: { error: { code: 503, message: "The service is currently unavailable.", status: "UNAVAILABLE" } } });
    expect((await failure(execute(input, ctx()), contract, FAKE_KEY)).code).toBe("upstream_unavailable");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: PATH, drop: true, times: 2 });
    expect((await failure(execute(input, ctx()), contract, FAKE_KEY)).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable", async () => {
    expect((await failure(execute(input, ctx(conn({ apiBase: "http://127.0.0.1:1" }))), contract, FAKE_KEY)).code).toBe("upstream_unavailable");
  });
});
