// The leonardo nodes against the fake Leonardo.Ai: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import startGeneration from "../nodes/v1/leonardo/start-generation/start-generation";
import startGenerationContract from "../nodes/v1/leonardo/start-generation/start-generation.contract.json";
import getGeneration from "../nodes/v1/leonardo/get-generation/get-generation";
import getGenerationContract from "../nodes/v1/leonardo/get-generation/get-generation.contract.json";
import listModels from "../nodes/v1/leonardo/list-models/list-models";
import listModelsContract from "../nodes/v1/leonardo/list-models/list-models.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-leonardo-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { leonardo: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("leonardo/start-generation@1", () => {
  const input = { model: "flux-schnell", prompt: "a cat", width: 1024, height: 1024, quantity: 1, parameters: { seed: 7 } };

  test("POST /v2/generations: what it sends and what it answers", async () => {
    const out = await startGeneration(input as any, ctx());
    expect(out).toEqual({ status: "started", generationId: "g1", costUsd: "0.7071" } as any);
    fits(out, startGenerationContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/generations");
    expect(req.body).toEqual({ model: "flux-schnell", public: false, parameters: { prompt: "a cat", width: 1024, height: 1024, quantity: 1, seed: 7 } });
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await startGeneration(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, startGenerationContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("a refusal inside a 200: its own status and reason", async () => {
    const refused = (statusCode: number) => fake.script({ path: "/v2/generations", status: 200, body: [{ message: "An error occurred.", extensions: { statusCode, details: { message: "parameters.prompt is too long" } } }] });
    refused(400);
    const e = await failure(startGeneration(input, ctx()), startGenerationContract, conn);
    expect(e.code).toBe("invalid_input");
    expect(e.message).toBe("parameters.prompt is too long");
    refused(402);
    expect((await failure(startGeneration(input, ctx()), startGenerationContract, conn)).code).toBe("quota_exceeded");
  });
});

describe("leonardo/get-generation@1", () => {
  const input = { generationId: "g1" };

  test("GET /v1/generations/g1: what it sends and what it answers", async () => {
    const out = await getGeneration(input as any, ctx());
    expect(out).toEqual({ generationId: "g1", state: "succeeded", files: [ { id: "i1", url: "https://cdn.leonardo.ai/a.jpg", videoUrl: null, nsfw: false } ] } as any);
    fits(out, getGenerationContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/generations/g1");
  });

  test("an id nobody has: not_found", async () => {
    fake.script({ path: "/v1/generations/g1", status: 200, body: { generations_by_pk: null } });
    expect((await failure(getGeneration(input, ctx()), getGenerationContract, conn)).code).toBe("not_found");
  });
});

describe("leonardo/list-models@1", () => {
  const input = {};

  test("GET /v2/models: what it sends and what it answers", async () => {
    const out = await listModels(input as any, ctx());
    expect(out).toEqual({ models: [ { id: "FLUX_SCHNELL", name: "FLUX Schnell", parameters: { type: "object" } } ] } as any);
    fits(out, listModelsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v2/models");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [startGeneration, { model: "flux-schnell", prompt: "a cat", width: 1024, height: 1024, quantity: 1, parameters: { seed: 7 } }, startGenerationContract, "/v2/generations"],
  [getGeneration, { generationId: "g1" }, getGenerationContract, "/v1/generations/g1"],
  [listModels, {}, listModelsContract, "/v2/models"],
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
    const e: any = await run(input, ctx({ connections: { leonardo: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
