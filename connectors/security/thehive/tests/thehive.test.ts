// The thehive nodes against the fake TheHive: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createAlert from "../nodes/v1/thehive/create-alert/create-alert";
import createAlertContract from "../nodes/v1/thehive/create-alert/create-alert.contract.json";
import createCase from "../nodes/v1/thehive/create-case/create-case";
import createCaseContract from "../nodes/v1/thehive/create-case/create-case.contract.json";
import commentCase from "../nodes/v1/thehive/comment-case/comment-case";
import commentCaseContract from "../nodes/v1/thehive/comment-case/comment-case.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-thehive-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { thehive: { ...conn, url: fake.url } },
  ...over,
});

describe("thehive/create-alert@1", () => {
  const input = { type: "siem", source: "waf", sourceRef: "42", title: "Scan", description: "Many 404s", observables: [ { dataType: "ip", data: "192.0.2.1" } ] };

  test("POST /api/v1/alert: what it sends and what it answers", async () => {
    const out = await createAlert(input as any, ctx());
    expect(out).toEqual({ id: "~1", status: "New" } as any);
    fits(out, createAlertContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/alert");
    expect(req.body).toEqual({ type: "siem", source: "waf", sourceRef: "42", title: "Scan", description: "Many 404s", severity: 2, observables: [ { dataType: "ip", data: "192.0.2.1" } ] });
  });
});

describe("thehive/create-case@1", () => {
  const input = { title: "Phishing", description: "Seen", severity: "high", tasks: [ "Block" ] };

  test("POST /api/v1/case: what it sends and what it answers", async () => {
    const out = await createCase(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "~2", number: 7 } as any);
    fits(out, createCaseContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/case");
    expect(req.body).toEqual({ title: "Phishing", description: "Seen", severity: 3, tasks: [ { title: "Block" } ] });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createCase(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createCaseContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("thehive/comment-case@1", () => {
  const input = { caseId: "7", message: "Blocked" };

  test("POST /api/v1/case/7/comment: what it sends and what it answers", async () => {
    const out = await commentCase(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "~3" } as any);
    fits(out, commentCaseContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/case/7/comment");
    expect(req.body).toEqual({ message: "Blocked" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await commentCase(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, commentCaseContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createAlert, { type: "siem", source: "waf", sourceRef: "42", title: "Scan", description: "Many 404s", observables: [ { dataType: "ip", data: "192.0.2.1" } ] }, createAlertContract, "/api/v1/alert"],
  [createCase, { title: "Phishing", description: "Seen", severity: "high", tasks: [ "Block" ] }, createCaseContract, "/api/v1/case"],
  [commentCase, { caseId: "7", message: "Blocked" }, commentCaseContract, "/api/v1/case/7/comment"],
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
    const e: any = await run(input, ctx({ connections: { thehive: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
