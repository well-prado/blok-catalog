// The lambda nodes against the fake AWS Lambda: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import invoke from "../nodes/v1/lambda/invoke/invoke";
import invokeContract from "../nodes/v1/lambda/invoke/invoke.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { region: "us-east-1", accessKeyId: "fake-lambda-accesskeyid", secretAccessKey: "fake-lambda-secretaccesskey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { lambda: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("lambda/invoke@1", () => {
  const input = { function: "resize", payload: { width: 100 } };

  test("POST /2015-03-31/functions/resize/invocations: what it sends and what it answers", async () => {
    const out = await invoke(input as any, ctx());
    expect(out).toEqual({ status: "done", result: { ok: true } } as any);
    fits(out, invokeContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/2015-03-31/functions/resize/invocations");
    expect(req.body).toEqual({ width: 100 });
    expect(req.headers.get("x-amz-invocation-type")).toBe("RequestResponse");
  });

  test("a step that has started before sends nothing: maybe_invoked", async () => {
    const out = await invoke(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_invoked");
    fits(out, invokeContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("the function threw: lambda_function_error", async () => {
    const e = await failure(invoke({ function: "broken" }, ctx()), invokeContract, conn);
    expect([e.code, e.message]).toEqual(["lambda_function_error", "TypeError: x is not a function"]);
  });

  test("in the background; and again when it is repeatable", async () => {
    fake.script({ path: "/2015-03-31/functions/*/invocations", status: 202, body: "" });
    expect(await invoke({ ...input, background: true }, ctx())).toEqual({ status: "queued" });
    expect((await invoke({ ...input, repeatable: true }, ctx({ stepStarts: 2 }))).status).toBe("done");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [invoke, { function: "resize", payload: { width: 100 } }, invokeContract, "/2015-03-31/functions/resize/invocations"],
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
    const e: any = await run(input, ctx({ connections: { lambda: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
