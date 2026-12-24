// The loki nodes against the fake Grafana Loki: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import pushLogs from "../nodes/v1/loki/push-logs/push-logs";
import pushLogsContract from "../nodes/v1/loki/push-logs/push-logs.contract.json";
import queryLogs from "../nodes/v1/loki/query-logs/query-logs";
import queryLogsContract from "../nodes/v1/loki/query-logs/query-logs.contract.json";
import queryMetric from "../nodes/v1/loki/query-metric/query-metric";
import queryMetricContract from "../nodes/v1/loki/query-metric/query-metric.contract.json";
import listLabelValues from "../nodes/v1/loki/list-label-values/list-label-values";
import listLabelValuesContract from "../nodes/v1/loki/list-label-values/list-label-values.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = {};
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { loki: { ...conn, url: fake.url } },
  ...over,
});

describe("loki/push-logs@1", () => {
  const input = { labels: { app: "loja" }, lines: [ { time: "2026-01-01T00:00:00.1234567Z", line: "oi", metadata: { trace: "1" } }, { time: "2026-01-01T00:00:00Z", line: "erro", labels: { level: "error" } } ] };

  test("POST /loki/api/v1/push: what it sends and what it answers", async () => {
    const out = await pushLogs(input as any, ctx());
    expect(out).toEqual({ written: 2 } as any);
    fits(out, pushLogsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/loki/api/v1/push");
    expect(req.body).toEqual({ streams: [ { stream: { app: "loja" }, values: [ [ "1767225600123456700", "oi", { trace: "1" } ] ] }, { stream: { app: "loja", level: "error" }, values: [ [ "1767225600000000000", "erro" ] ] } ] });
  });

  test("a login and a tenant", async () => {
    await pushLogs(input as any, ctx({ connections: { loki: { url: fake.url, username: "u", password: "p", tenant: "t1" } } }));
    expect([fake.requests[0]!.headers.get("authorization"), fake.requests[0]!.headers.get("x-scope-orgid")]).toEqual(["Basic dTpw", "t1"]);
  });
});

describe("loki/query-logs@1", () => {
  const input = { query: "{app=\"loja\"}", from: "2026-01-01T00:00:00Z", limit: 10 };

  test("GET /loki/api/v1/query_range: what it sends and what it answers", async () => {
    const out = await queryLogs(input as any, ctx());
    expect(out).toEqual({ lines: [ { time: "2026-01-01T00:00:01.1234567Z", line: "dois", labels: { app: "loja", level: "error" } }, { time: "2026-01-01T00:00:00.000Z", line: "um", labels: { app: "loja" } } ] } as any);
    fits(out, queryLogsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/loki/api/v1/query_range");
    expect(Object.fromEntries(req.query)).toEqual({ query: "{app=\"loja\"}", start: "1767225600000000000", limit: "10" });
  });
});

describe("loki/query-metric@1", () => {
  const input = { query: "sum by (level) (count_over_time({app=\"loja\"}[1h]))" };

  test("GET /loki/api/v1/query: what it sends and what it answers", async () => {
    const out = await queryMetric(input as any, ctx());
    expect(out).toEqual({ values: [ { labels: { level: "error" }, value: 3 } ] } as any);
    fits(out, queryMetricContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/loki/api/v1/query");
    expect(Object.fromEntries(req.query)).toEqual({ query: "sum by (level) (count_over_time({app=\"loja\"}[1h]))" });
  });
});

describe("loki/list-label-values@1", () => {
  const input = { label: "app" };

  test("GET /loki/api/v1/label/app/values: what it sends and what it answers", async () => {
    const out = await listLabelValues(input as any, ctx());
    expect(out).toEqual({ values: [ "loja" ] } as any);
    fits(out, listLabelValuesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/loki/api/v1/label/app/values");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [pushLogs, { labels: { app: "loja" }, lines: [ { time: "2026-01-01T00:00:00.1234567Z", line: "oi", metadata: { trace: "1" } }, { time: "2026-01-01T00:00:00Z", line: "erro", labels: { level: "error" } } ] }, pushLogsContract, "/loki/api/v1/push"],
  [queryLogs, { query: "{app=\"loja\"}", from: "2026-01-01T00:00:00Z", limit: 10 }, queryLogsContract, "/loki/api/v1/query_range"],
  [queryMetric, { query: "sum by (level) (count_over_time({app=\"loja\"}[1h]))" }, queryMetricContract, "/loki/api/v1/query"],
  [listLabelValues, { label: "app" }, listLabelValuesContract, "/loki/api/v1/label/app/values"],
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
    const e: any = await run(input, ctx({ connections: { loki: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
