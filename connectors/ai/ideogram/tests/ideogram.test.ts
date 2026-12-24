// The ideogram nodes against the fake Ideogram: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import generateImage from "../nodes/v1/ideogram/generate-image/generate-image";
import generateImageContract from "../nodes/v1/ideogram/generate-image/generate-image.contract.json";
import remixImage from "../nodes/v1/ideogram/remix-image/remix-image";
import remixImageContract from "../nodes/v1/ideogram/remix-image/remix-image.contract.json";
import removeBackground from "../nodes/v1/ideogram/remove-background/remove-background";
import removeBackgroundContract from "../nodes/v1/ideogram/remove-background/remove-background.contract.json";
import getGeneration from "../nodes/v1/ideogram/get-generation/get-generation";
import getGenerationContract from "../nodes/v1/ideogram/get-generation/get-generation.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-ideogram-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { ideogram: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("ideogram/generate-image@1", () => {
  const input = { prompt: "a poster that says BLOK", count: 2, aspectRatio: "9x16", style: "design" };

  test("POST /image/generate/auto: what it sends and what it answers", async () => {
    const out = await generateImage(input as any, ctx());
    expect(out).toEqual({ status: "started", generationId: "g1" } as any);
    fits(out, generateImageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/image/generate/auto");
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await generateImage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, generateImageContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("the fields as a form, and the work not waited for", async () => {
    await generateImage(input as any, ctx());
    const form = String(fake.requests[0]!.body);
    for (const [name, value] of [["prompt", "a poster that says BLOK"], ["num_images", "2"], ["aspect_ratio", "9x16"], ["style_type", "design"], ["async", "true"]]) expect(form).toMatch(new RegExp(`name="${name}"\r\n\r\n${value}\r\n`));
    expect(form).not.toContain("seed");
  });
});

describe("ideogram/remix-image@1", () => {
  const input = { contentBase64: "aGk=", prompt: "in watercolour", weight: 60 };

  test("POST /image/remix/auto: what it sends and what it answers", async () => {
    const out = await remixImage(input as any, ctx());
    expect(out).toEqual({ status: "started", generationId: "g1" } as any);
    fits(out, remixImageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/image/remix/auto");
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await remixImage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, remixImageContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("the picture goes as a file, from a data: URI too", async () => {
    await remixImage({ ...input, contentBase64: "data:image/png;base64,aGk=" }, ctx());
    const form = String(fake.requests[0]!.body);
    expect(form).toMatch(/name="image"; filename="image"\r\n[^]*\r\n\r\nhi\r\n/);
    expect(form).toMatch(/name="image_weight"\r\n\r\n60\r\n/);
  });
});

describe("ideogram/remove-background@1", () => {
  const input = { contentBase64: "aGk=" };

  test("POST /image/remove-background/ideogram-1: what it sends and what it answers", async () => {
    const out = await removeBackground(input as any, ctx());
    expect(out).toEqual({ status: "started", generationId: "g1" } as any);
    fits(out, removeBackgroundContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/image/remove-background/ideogram-1");
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await removeBackground(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, removeBackgroundContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("ideogram/get-generation@1", () => {
  const input = { generationId: "g1" };

  test("GET /generations/g1: what it sends and what it answers", async () => {
    const out = await getGeneration(input as any, ctx());
    expect(out).toEqual({ generationId: "g1", state: "succeeded", images: [ { url: "https://ideogram.ai/a.png", safe: true, resolution: "1024x1024", prompt: "a poster" }, { url: null, safe: false, resolution: "1024x1024", prompt: "a poster" } ], error: null } as any);
    fits(out, getGenerationContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/generations/g1");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [generateImage, { prompt: "a poster that says BLOK", count: 2, aspectRatio: "9x16", style: "design" }, generateImageContract, "/image/generate/auto"],
  [remixImage, { contentBase64: "aGk=", prompt: "in watercolour", weight: 60 }, remixImageContract, "/image/remix/auto"],
  [removeBackground, { contentBase64: "aGk=" }, removeBackgroundContract, "/image/remove-background/ideogram-1"],
  [getGeneration, { generationId: "g1" }, getGenerationContract, "/generations/g1"],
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
    const e: any = await run(input, ctx({ connections: { ideogram: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
