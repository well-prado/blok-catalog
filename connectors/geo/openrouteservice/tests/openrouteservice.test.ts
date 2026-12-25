// The openrouteservice nodes against the fake OpenRouteService: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import getRoute from "../nodes/v1/openrouteservice/get-route/get-route";
import getRouteContract from "../nodes/v1/openrouteservice/get-route/get-route.contract.json";
import getMatrix from "../nodes/v1/openrouteservice/get-matrix/get-matrix";
import getMatrixContract from "../nodes/v1/openrouteservice/get-matrix/get-matrix.contract.json";
import getReachableArea from "../nodes/v1/openrouteservice/get-reachable-area/get-reachable-area";
import getReachableAreaContract from "../nodes/v1/openrouteservice/get-reachable-area/get-reachable-area.contract.json";
import searchAddress from "../nodes/v1/openrouteservice/search-address/search-address";
import searchAddressContract from "../nodes/v1/openrouteservice/search-address/search-address.contract.json";
import findAddress from "../nodes/v1/openrouteservice/find-address/find-address";
import findAddressContract from "../nodes/v1/openrouteservice/find-address/find-address.contract.json";
import planVisits from "../nodes/v1/openrouteservice/plan-visits/plan-visits";
import planVisitsContract from "../nodes/v1/openrouteservice/plan-visits/plan-visits.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-openrouteservice-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { openrouteservice: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("openrouteservice/get-route@1", () => {
  const input = { profile: "driving-car", points: [ { lat: -22.9, lng: -47.06 }, { lat: -23.55, lng: -46.63 } ], language: "pt", avoid: [ "tollways" ] };

  test("POST /openrouteservice/v2/directions/driving-car: what it sends and what it answers", async () => {
    const out = await getRoute(input as any, ctx());
    expect(out).toEqual({ meters: 98000.5, seconds: 5400.1, polyline: "ghrlHkr~s@", steps: [ { instruction: "Siga para leste", street: null, meters: 98000.5, seconds: 5400.1 } ] } as any);
    fits(out, getRouteContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/openrouteservice/v2/directions/driving-car");
    expect(req.body).toEqual({ coordinates: [ [ -47.06, -22.9 ], [ -46.63, -23.55 ] ], language: "pt", instructions: true, options: { avoid_features: [ "tollways" ] } });
  });

  test("a key it does not know is unauthorized, a used up day quota_exceeded, both 403", async () => {
    for (const [error, want] of [["Access to this API has been disallowed", "unauthorized"], ["Quota exceeded", "quota_exceeded"]] as const) {
      fake.script({ path: "/openrouteservice/v2/directions/driving-car", status: 403, body: { error } });
      expect((await failure(getRoute(input as any, ctx()), getRouteContract, conn)).code).toBe(want);
    }
  });
});

describe("openrouteservice/get-matrix@1", () => {
  const input = { profile: "driving-car", origins: [ { lat: -22.9, lng: -47.06 } ], destinations: [ { lat: -23.55, lng: -46.63 }, { lat: -22.9, lng: -47.06 } ] };

  test("POST /openrouteservice/v2/matrix/driving-car: what it sends and what it answers", async () => {
    const out = await getMatrix(input as any, ctx());
    expect(out).toEqual({ seconds: [ [ 5400.1, null ] ], meters: [ [ 98000.5, null ] ] } as any);
    fits(out, getMatrixContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/openrouteservice/v2/matrix/driving-car");
    expect(req.body).toEqual({ locations: [ [ -47.06, -22.9 ], [ -46.63, -23.55 ], [ -47.06, -22.9 ] ], sources: [ 0 ], destinations: [ 1, 2 ], metrics: [ "duration", "distance" ] });
  });
});

describe("openrouteservice/get-reachable-area@1", () => {
  const input = { profile: "foot-walking", from: { lat: -22.9, lng: -47.06 }, minutes: [ 10 ] };

  test("POST /openrouteservice/v2/isochrones/foot-walking: what it sends and what it answers", async () => {
    const out = await getReachableArea(input as any, ctx());
    expect(out).toEqual({ areas: [ { limit: 10, geometry: { type: "Polygon", coordinates: [ [ [ -47, -22 ], [ -47, -23 ], [ -46, -22 ], [ -47, -22 ] ] ] } } ] } as any);
    fits(out, getReachableAreaContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/openrouteservice/v2/isochrones/foot-walking");
    expect(req.body).toEqual({ locations: [ [ -47.06, -22.9 ] ], range: [ 600 ], range_type: "time", location_type: "start" });
  });
});

describe("openrouteservice/search-address@1", () => {
  const input = { text: "Av. Paulista 1000", country: "BR", near: { lat: -23.55, lng: -46.63 }, limit: 1 };

  test("GET /pelias/v1/search: what it sends and what it answers", async () => {
    const out = await searchAddress(input as any, ctx());
    expect(out).toEqual({ places: [ { label: "Avenida Paulista 1000, São Paulo", lat: -23.56, lng: -46.65, kind: "address", confidence: 1 } ] } as any);
    fits(out, searchAddressContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/pelias/v1/search");
    expect(Object.fromEntries(req.query)).toEqual({ text: "Av. Paulista 1000", "boundary.country": "BR", "focus.point.lat": "-23.55", "focus.point.lon": "-46.63", size: "1" });
  });
});

describe("openrouteservice/find-address@1", () => {
  const input = { lat: -23.55, lng: -46.63, limit: 1 };

  test("GET /pelias/v1/reverse: what it sends and what it answers", async () => {
    const out = await findAddress(input as any, ctx());
    expect(out).toEqual({ places: [ { label: "Praça da Sé, São Paulo", lat: -23.55, lng: -46.63, kind: "venue", meters: 250 } ] } as any);
    fits(out, findAddressContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/pelias/v1/reverse");
    expect(Object.fromEntries(req.query)).toEqual({ "point.lat": "-23.55", "point.lon": "-46.63", size: "1" });
  });
});

describe("openrouteservice/plan-visits@1", () => {
  const input = { vehicles: [ { id: 1, start: { lat: -22.9, lng: -47.06 }, capacity: 2, hours: { from: 0, to: 28800 } } ], visits: [ { id: 7, lat: -23.55, lng: -46.63, seconds: 300, amount: 1 }, { id: 8, lat: -22.9, lng: -47.06, amount: 5, between: { from: 0, to: 60 } } ] };

  test("POST /vroom/v0: what it sends and what it answers", async () => {
    const out = await planVisits(input as any, ctx());
    expect(out).toEqual({ routes: [ { vehicleId: 1, seconds: 5400, visits: [ { id: 7, arrival: 5400 } ] } ], left: [ 8 ] } as any);
    fits(out, planVisitsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/vroom/v0");
    expect(req.body).toEqual({ vehicles: [ { id: 1, profile: "driving-car", start: [ -47.06, -22.9 ], capacity: [ 2 ], time_window: [ 0, 28800 ] } ], jobs: [ { id: 7, location: [ -46.63, -23.55 ], service: 300, delivery: [ 1 ] }, { id: 8, location: [ -47.06, -22.9 ], delivery: [ 5 ], time_windows: [ [ 0, 60 ] ] } ] });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [getRoute, { profile: "driving-car", points: [ { lat: -22.9, lng: -47.06 }, { lat: -23.55, lng: -46.63 } ], language: "pt", avoid: [ "tollways" ] }, getRouteContract, "/openrouteservice/v2/directions/driving-car"],
  [getMatrix, { profile: "driving-car", origins: [ { lat: -22.9, lng: -47.06 } ], destinations: [ { lat: -23.55, lng: -46.63 }, { lat: -22.9, lng: -47.06 } ] }, getMatrixContract, "/openrouteservice/v2/matrix/driving-car"],
  [getReachableArea, { profile: "foot-walking", from: { lat: -22.9, lng: -47.06 }, minutes: [ 10 ] }, getReachableAreaContract, "/openrouteservice/v2/isochrones/foot-walking"],
  [searchAddress, { text: "Av. Paulista 1000", country: "BR", near: { lat: -23.55, lng: -46.63 }, limit: 1 }, searchAddressContract, "/pelias/v1/search"],
  [findAddress, { lat: -23.55, lng: -46.63, limit: 1 }, findAddressContract, "/pelias/v1/reverse"],
  [planVisits, { vehicles: [ { id: 1, start: { lat: -22.9, lng: -47.06 }, capacity: 2, hours: { from: 0, to: 28800 } } ], visits: [ { id: 7, lat: -23.55, lng: -46.63, seconds: 300, amount: 1 }, { id: 8, lat: -22.9, lng: -47.06, amount: 5, between: { from: 0, to: 60 } } ] }, planVisitsContract, "/vroom/v0"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [429, "rate_limited"],
    [503, "upstream_unavailable"],
  ])("HTTP %d: %s, in the service's words", async (status, code) => {
    fake.script({ path, status, body: refusal(status, "the reason given"), times: 2 });
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe(code);
    expect(e.message).toContain("the reason given");
  });

  test("a 429 that names a wait: BLOK gets it as retryAfterMs", async () => {
    fake.script({ path, status: 429, headers: { "retry-after": "30" }, body: refusal(429, "slow down") });
    expect(await failure(run(input, ctx()), contract, conn)).toMatchObject({ code: "rate_limited", retryAfterMs: 30_000 });
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { openrouteservice: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
