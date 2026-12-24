// The phantombuster nodes against the fake PhantomBuster: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import launchAgent from "../nodes/v1/phantombuster/launch-agent/launch-agent";
import launchAgentContract from "../nodes/v1/phantombuster/launch-agent/launch-agent.contract.json";
import getRun from "../nodes/v1/phantombuster/get-run/get-run";
import getRunContract from "../nodes/v1/phantombuster/get-run/get-run.contract.json";
import getResult from "../nodes/v1/phantombuster/get-result/get-result";
import getResultContract from "../nodes/v1/phantombuster/get-result/get-result.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-phantombuster-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { phantombuster: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("phantombuster/launch-agent@1", () => {
  const input = { agentId: "11", bonusArgument: { numberOfProfiles: 5 } };

  test("POST /agents/launch: what it sends and what it answers", async () => {
    const out = await launchAgent(input as any, ctx());
    expect(out).toEqual({ status: "launched", containerId: "c1" } as any);
    fits(out, launchAgentContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/agents/launch");
    expect(req.body).toEqual({ id: "11", bonusArgument: { numberOfProfiles: 5 } });
  });

  test("a step that has started before sends nothing: maybe_launched", async () => {
    const out = await launchAgent(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_launched");
    fits(out, launchAgentContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("phantombuster/get-run@1", () => {
  const input = { containerId: "c1" };

  test("GET /containers/fetch: what it sends and what it answers", async () => {
    const out = await getRun(input as any, ctx());
    expect(out).toEqual({ state: "finished", done: true, exitCode: 0, endReason: "finished" } as any);
    fits(out, getRunContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/containers/fetch");
    expect(Object.fromEntries(req.query)).toEqual({ id: "c1" });
  });
});

describe("phantombuster/get-result@1", () => {
  const input = { containerId: "c1" };

  test("GET /containers/fetch-result-object: what it sends and what it answers", async () => {
    const out = await getResult(input as any, ctx());
    expect(out).toEqual({ result: [ { name: "Ada" } ] } as any);
    fits(out, getResultContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/containers/fetch-result-object");
    expect(Object.fromEntries(req.query)).toEqual({ id: "c1" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [launchAgent, { agentId: "11", bonusArgument: { numberOfProfiles: 5 } }, launchAgentContract, "/agents/launch"],
  [getRun, { containerId: "c1" }, getRunContract, "/containers/fetch"],
  [getResult, { containerId: "c1" }, getResultContract, "/containers/fetch-result-object"],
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
    const e: any = await run(input, ctx({ connections: { phantombuster: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
