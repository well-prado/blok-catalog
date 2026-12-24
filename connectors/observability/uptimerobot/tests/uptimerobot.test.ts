// The uptimerobot nodes against the fake UptimeRobot: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import listMonitors from "../nodes/v1/uptimerobot/list-monitors/list-monitors";
import listMonitorsContract from "../nodes/v1/uptimerobot/list-monitors/list-monitors.contract.json";
import createMonitor from "../nodes/v1/uptimerobot/create-monitor/create-monitor";
import createMonitorContract from "../nodes/v1/uptimerobot/create-monitor/create-monitor.contract.json";
import pauseMonitor from "../nodes/v1/uptimerobot/pause-monitor/pause-monitor";
import pauseMonitorContract from "../nodes/v1/uptimerobot/pause-monitor/pause-monitor.contract.json";
import startMonitor from "../nodes/v1/uptimerobot/start-monitor/start-monitor";
import startMonitorContract from "../nodes/v1/uptimerobot/start-monitor/start-monitor.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-uptimerobot-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { uptimerobot: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("uptimerobot/list-monitors@1", () => {
  const input = { status: "UP" };

  test("GET /monitors: what it sends and what it answers", async () => {
    const out = await listMonitors(input as any, ctx());
    expect(out).toEqual({ monitors: [ { id: "1", name: "Site", url: "https://example.com", type: "HTTP", status: "UP", interval: 300 } ], cursor: "9" } as any);
    fits(out, listMonitorsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/monitors");
    expect(Object.fromEntries(req.query)).toEqual({ status: "UP", limit: "50" });
  });
});

describe("uptimerobot/create-monitor@1", () => {
  const input = { name: "Site", url: "https://example.com" };

  test("POST /monitors: what it sends and what it answers", async () => {
    const out = await createMonitor(input as any, ctx());
    expect(out).toEqual({ status: "created", monitor: { id: "1", name: "Site", url: "https://example.com", type: "HTTP", status: "UP", interval: 300 } } as any);
    fits(out, createMonitorContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/monitors");
    expect(req.body).toEqual({ type: "HTTP", friendlyName: "Site", url: "https://example.com", interval: 300, timeout: 30 });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createMonitor(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createMonitorContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("uptimerobot/pause-monitor@1", () => {
  const input = { id: "1" };

  test("POST /monitors/1/pause: what it sends and what it answers", async () => {
    const out = await pauseMonitor(input as any, ctx());
    expect(out).toEqual({ monitor: { id: "1", name: "Site", url: "https://example.com", type: "HTTP", status: "UP", interval: 300 } } as any);
    fits(out, pauseMonitorContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/monitors/1/pause");
    expect(req.body).toEqual({});
  });
});

describe("uptimerobot/start-monitor@1", () => {
  const input = { id: "1" };

  test("POST /monitors/1/start: what it sends and what it answers", async () => {
    const out = await startMonitor(input as any, ctx());
    expect(out).toEqual({ monitor: { id: "1", name: "Site", url: "https://example.com", type: "HTTP", status: "UP", interval: 300 } } as any);
    fits(out, startMonitorContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/monitors/1/start");
    expect(req.body).toEqual({});
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listMonitors, { status: "UP" }, listMonitorsContract, "/monitors"],
  [createMonitor, { name: "Site", url: "https://example.com" }, createMonitorContract, "/monitors"],
  [pauseMonitor, { id: "1" }, pauseMonitorContract, "/monitors/1/pause"],
  [startMonitor, { id: "1" }, startMonitorContract, "/monitors/1/start"],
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
    const e: any = await run(input, ctx({ connections: { uptimerobot: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
