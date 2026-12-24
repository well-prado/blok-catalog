// The circleci nodes against the fake CircleCI: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import runPipeline from "../nodes/v1/circleci/run-pipeline/run-pipeline";
import runPipelineContract from "../nodes/v1/circleci/run-pipeline/run-pipeline.contract.json";
import getPipeline from "../nodes/v1/circleci/get-pipeline/get-pipeline";
import getPipelineContract from "../nodes/v1/circleci/get-pipeline/get-pipeline.contract.json";
import rerunWorkflow from "../nodes/v1/circleci/rerun-workflow/rerun-workflow";
import rerunWorkflowContract from "../nodes/v1/circleci/rerun-workflow/rerun-workflow.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-circleci-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { circleci: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("circleci/run-pipeline@1", () => {
  const input = { project: "gh/acme/api", branch: "main", parameters: { deploy: true } };

  test("POST /project/gh/acme/api/pipeline: what it sends and what it answers", async () => {
    const out = await runPipeline(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "p1", number: 25, state: "pending" } as any);
    fits(out, runPipelineContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/project/gh/acme/api/pipeline");
    expect(req.body).toEqual({ branch: "main", parameters: { deploy: true } });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await runPipeline(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, runPipelineContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("circleci/get-pipeline@1", () => {
  const input = { id: "p1" };

  test("GET /pipeline/p1/workflow: what it sends and what it answers", async () => {
    const out = await getPipeline(input as any, ctx());
    expect(out).toEqual({ workflows: [ { id: "w1", name: "test", status: "success", createdAt: "2026-01-01T00:00:00Z", stoppedAt: "2026-01-01T00:00:00Z" } ], done: true, succeeded: true } as any);
    fits(out, getPipelineContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/pipeline/p1/workflow");
  });
});

describe("circleci/rerun-workflow@1", () => {
  const input = { id: "w1", onlyFailed: true };

  test("POST /workflow/w1/rerun: what it sends and what it answers", async () => {
    const out = await rerunWorkflow(input as any, ctx());
    expect(out).toEqual({ status: "created", id: "w2" } as any);
    fits(out, rerunWorkflowContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/workflow/w1/rerun");
    expect(req.body).toEqual({ from_failed: true });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await rerunWorkflow(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, rerunWorkflowContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [runPipeline, { project: "gh/acme/api", branch: "main", parameters: { deploy: true } }, runPipelineContract, "/project/gh/acme/api/pipeline"],
  [getPipeline, { id: "p1" }, getPipelineContract, "/pipeline/p1/workflow"],
  [rerunWorkflow, { id: "w1", onlyFailed: true }, rerunWorkflowContract, "/workflow/w1/rerun"],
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
    const e: any = await run(input, ctx({ connections: { circleci: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
