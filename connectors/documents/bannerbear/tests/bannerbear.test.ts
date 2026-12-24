// The bannerbear nodes against the fake Bannerbear: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createImage from "../nodes/v1/bannerbear/create-image/create-image";
import createImageContract from "../nodes/v1/bannerbear/create-image/create-image.contract.json";
import getImage from "../nodes/v1/bannerbear/get-image/get-image";
import getImageContract from "../nodes/v1/bannerbear/get-image/get-image.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-bannerbear-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { bannerbear: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("bannerbear/create-image@1", () => {
  const input = { template: "t1", objects: [ { name: "title", text: "Hello" } ] };

  test("POST /images: what it sends and what it answers", async () => {
    const out = await createImage(input as any, ctx());
    expect(out).toEqual({ id: "i1", status: "pending", png: null, jpg: null, pdf: null, error: null } as any);
    fits(out, createImageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/images");
    expect(req.body).toEqual({ template: "t1", modifications: { objects: [ { name: "title", text: "Hello" } ] } });
  });
});

describe("bannerbear/get-image@1", () => {
  const input = { id: "i1" };

  test("GET /images/i1: what it sends and what it answers", async () => {
    const out = await getImage(input as any, ctx());
    expect(out).toEqual({ id: "i1", status: "completed", png: "https://images.bannerbear.com/i1.png", jpg: null, pdf: null, error: null } as any);
    fits(out, getImageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/images/i1");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createImage, { template: "t1", objects: [ { name: "title", text: "Hello" } ] }, createImageContract, "/images"],
  [getImage, { id: "i1" }, getImageContract, "/images/i1"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [402, "quota_exceeded"],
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
    const e: any = await run(input, ctx({ connections: { bannerbear: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
