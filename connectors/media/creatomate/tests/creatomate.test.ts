// The creatomate nodes against the fake Creatomate: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createRender from "../nodes/v1/creatomate/create-render/create-render";
import createRenderContract from "../nodes/v1/creatomate/create-render/create-render.contract.json";
import getRender from "../nodes/v1/creatomate/get-render/get-render";
import getRenderContract from "../nodes/v1/creatomate/get-render/get-render.contract.json";
import listTemplates from "../nodes/v1/creatomate/list-templates/list-templates";
import listTemplatesContract from "../nodes/v1/creatomate/list-templates/list-templates.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-creatomate-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { creatomate: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("creatomate/create-render@1", () => {
  const input = { templateId: "tpl_1", modifications: { Title: "Hi" }, scale: 0.5, reference: "order-1" };

  test("POST /renders: what it sends and what it answers", async () => {
    const out = await createRender(input as any, ctx());
    expect(out).toEqual({ status: "started", renderId: "rd1", problems: [ "No element named Title" ] } as any);
    fits(out, createRenderContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/renders");
    expect(req.body).toEqual({ template_id: "tpl_1", modifications: { Title: "Hi" }, render_scale: 0.5, metadata: "order-1" });
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await createRender(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, createRenderContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("creatomate/get-render@1", () => {
  const input = { renderId: "rd1" };

  test("GET /renders/rd1: what it sends and what it answers", async () => {
    const out = await getRender(input as any, ctx());
    expect(out).toEqual({ renderId: "rd1", state: "succeeded", url: "https://cdn.creatomate.com/renders/rd1.mp4", width: 1080, height: 1920, durationSeconds: 12.5, error: null, reference: "order-1" } as any);
    fits(out, getRenderContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/renders/rd1");
  });

  test("no address while the file does not exist", async () => {
    fake.script({ path: "/renders/rd1", status: 200, body: { id: "rd1", status: "rendering", url: "https://cdn.creatomate.com/renders/rd1.mp4" } });
    expect(await getRender(input, ctx())).toMatchObject({ state: "running", url: null });
  });
});

describe("creatomate/list-templates@1", () => {
  const input = { tags: [ "reels" ] };

  test("GET /templates: what it sends and what it answers", async () => {
    const out = await listTemplates(input as any, ctx());
    expect(out).toEqual({ templates: [ { templateId: "tpl_1", name: "Reel", tags: [ "reels" ] } ] } as any);
    fits(out, listTemplatesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/templates");
    expect(Object.fromEntries(req.query)).toEqual({ tags: "reels" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createRender, { templateId: "tpl_1", modifications: { Title: "Hi" }, scale: 0.5, reference: "order-1" }, createRenderContract, "/renders"],
  [getRender, { renderId: "rd1" }, getRenderContract, "/renders/rd1"],
  [listTemplates, { tags: [ "reels" ] }, listTemplatesContract, "/templates"],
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
    const e: any = await run(input, ctx({ connections: { creatomate: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
