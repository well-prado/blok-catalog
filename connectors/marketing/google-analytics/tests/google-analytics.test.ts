// The google-analytics nodes against the fake the Google Analytics Data API: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import runReport from "../nodes/v1/google-analytics/run-report/run-report";
import runReportContract from "../nodes/v1/google-analytics/run-report/run-report.contract.json";
import runRealtimeReport from "../nodes/v1/google-analytics/run-realtime-report/run-realtime-report";
import runRealtimeReportContract from "../nodes/v1/google-analytics/run-realtime-report/run-realtime-report.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-google-analytics-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { google: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("google-analytics/run-report@1", () => {
  const input = { propertyId: "123", metrics: [ "activeUsers" ], dimensions: [ "country" ], from: "7daysAgo", to: "yesterday", orderBy: "activeUsers" };

  test("POST /v1beta/properties/123:runReport: what it sends and what it answers", async () => {
    const out = await runReport(input as any, ctx());
    expect(out).toEqual({ rows: [ { country: "Brazil", activeUsers: 42 } ], total: 1 } as any);
    fits(out, runReportContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1beta/properties/123:runReport");
    expect(req.body).toEqual({ dateRanges: [ { startDate: "7daysAgo", endDate: "yesterday" } ], metrics: [ { name: "activeUsers" } ], dimensions: [ { name: "country" } ], orderBys: [ { metric: { metricName: "activeUsers" }, desc: true } ], limit: "1000" });
  });
});

describe("google-analytics/run-realtime-report@1", () => {
  const input = { propertyId: "123", metrics: [ "activeUsers" ], dimensions: [ "country" ] };

  test("POST /v1beta/properties/123:runRealtimeReport: what it sends and what it answers", async () => {
    const out = await runRealtimeReport(input as any, ctx());
    expect(out).toEqual({ rows: [ { country: "Brazil", activeUsers: 42 } ], total: 1 } as any);
    fits(out, runRealtimeReportContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1beta/properties/123:runRealtimeReport");
    expect(req.body).toEqual({ metrics: [ { name: "activeUsers" } ], dimensions: [ { name: "country" } ], limit: "1000" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [runReport, { propertyId: "123", metrics: [ "activeUsers" ], dimensions: [ "country" ], from: "7daysAgo", to: "yesterday", orderBy: "activeUsers" }, runReportContract, "/v1beta/properties/123:runReport"],
  [runRealtimeReport, { propertyId: "123", metrics: [ "activeUsers" ], dimensions: [ "country" ] }, runRealtimeReportContract, "/v1beta/properties/123:runRealtimeReport"],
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

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { google: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
