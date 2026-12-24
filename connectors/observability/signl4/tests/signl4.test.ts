// The signl4 nodes against the fake SIGNL4: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import sendAlert from "../nodes/v1/signl4/send-alert/send-alert";
import sendAlertContract from "../nodes/v1/signl4/send-alert/send-alert.contract.json";
import resolveAlert from "../nodes/v1/signl4/resolve-alert/resolve-alert";
import resolveAlertContract from "../nodes/v1/signl4/resolve-alert/resolve-alert.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { teamSecret: "fake-signl4-teamsecret" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { signl4: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("signl4/send-alert@1", () => {
  const input = { title: "Database down", message: "No answer for 5 minutes", externalId: "db-1", scenario: "single_ack" };

  test("POST /fake-signl4-teamsecret: what it sends and what it answers", async () => {
    const out = await sendAlert(input as any, ctx());
    expect(out).toEqual({ status: "sent", eventId: "2518" } as any);
    fits(out, sendAlertContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/fake-signl4-teamsecret");
    expect(req.body).toEqual({ Title: "Database down", Message: "No answer for 5 minutes", "X-S4-ExternalID": "db-1", "X-S4-AlertingScenario": "single_ack", "X-S4-Status": "new" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendAlert(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendAlertContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("signl4/resolve-alert@1", () => {
  const input = { externalId: "db-1" };

  test("POST /fake-signl4-teamsecret: what it sends and what it answers", async () => {
    const out = await resolveAlert(input as any, ctx());
    expect(out).toEqual({ eventId: "2518" } as any);
    fits(out, resolveAlertContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/fake-signl4-teamsecret");
    expect(req.body).toEqual({ "X-S4-ExternalID": "db-1", "X-S4-Status": "resolved" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendAlert, { title: "Database down", message: "No answer for 5 minutes", externalId: "db-1", scenario: "single_ack" }, sendAlertContract, "/fake-signl4-teamsecret"],
  [resolveAlert, { externalId: "db-1" }, resolveAlertContract, "/fake-signl4-teamsecret"],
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
    const e: any = await run(input, ctx({ connections: { signl4: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
