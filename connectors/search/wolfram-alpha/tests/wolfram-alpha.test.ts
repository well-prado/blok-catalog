// The wolfram-alpha nodes against the fake Wolfram|Alpha: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import ask from "../nodes/v1/wolfram-alpha/ask/ask";
import askContract from "../nodes/v1/wolfram-alpha/ask/ask.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { appId: "fake-wolfram-alpha-appid" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { wolfram: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("wolfram-alpha/ask@1", () => {
  const input = { question: "2+2", units: "metric" };

  test("GET /llm-api: what it sends and what it answers", async () => {
    const out = await ask(input as any, ctx());
    expect(out).toEqual({ text: "Query:\n2+2\n\nResult:\n4" } as any);
    fits(out, askContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/llm-api");
    expect(Object.fromEntries(req.query)).toEqual({ input: "2+2", units: "metric" });
  });

  test("a question it does not understand: invalid_input, with its suggestions", async () => {
    fake.script({ path: "/llm-api", status: 501, body: "Things to try instead: 2 plus 2" });
    const e = await failure(ask(input as any, ctx()), askContract, conn);
    expect(e.code).toBe("invalid_input");
    expect(e.message).toContain("2 plus 2");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [ask, { question: "2+2", units: "metric" }, askContract, "/llm-api"],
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
    const e: any = await run(input, ctx({ connections: { wolfram: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
