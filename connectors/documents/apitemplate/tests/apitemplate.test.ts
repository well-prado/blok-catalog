// The apitemplate nodes against the fake APITemplate.io: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import createPdf from "../nodes/v1/apitemplate/create-pdf/create-pdf";
import createPdfContract from "../nodes/v1/apitemplate/create-pdf/create-pdf.contract.json";
import createPdfFromHtml from "../nodes/v1/apitemplate/create-pdf-from-html/create-pdf-from-html";
import createPdfFromHtmlContract from "../nodes/v1/apitemplate/create-pdf-from-html/create-pdf-from-html.contract.json";
import createImage from "../nodes/v1/apitemplate/create-image/create-image";
import createImageContract from "../nodes/v1/apitemplate/create-image/create-image.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-apitemplate-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { apitemplate: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("apitemplate/create-pdf@1", () => {
  const input = { templateId: "t1", data: { name: "Ada" } };

  test("POST /v2/create-pdf: what it sends and what it answers", async () => {
    const out = await createPdf(input as any, ctx());
    expect(out).toEqual({ url: "https://rest.apitemplate.io/v2/get-pdf/1", ref: "r1" } as any);
    fits(out, createPdfContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/create-pdf");
    expect(Object.fromEntries(req.query)).toEqual({ template_id: "t1" });
    expect(req.body).toEqual({ name: "Ada" });
  });

  test("HTTP 200 with status error: provider_rejected", async () => {
    fake.script({ path: "/v2/create-pdf", body: refusal(200, "no such template") });
    expect((await failure(createPdf(input, ctx()), createPdfContract, conn)).code).toBe("provider_rejected");
  });
});

describe("apitemplate/create-pdf-from-html@1", () => {
  const input = { html: "<h1>{{name}}</h1>", data: { name: "Ada" } };

  test("POST /v2/create-pdf-from-html: what it sends and what it answers", async () => {
    const out = await createPdfFromHtml(input as any, ctx());
    expect(out).toEqual({ url: "https://rest.apitemplate.io/v2/get-pdf/1", ref: "r1" } as any);
    fits(out, createPdfFromHtmlContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/create-pdf-from-html");
    expect(req.body).toEqual({ body: "<h1>{{name}}</h1>", data: { name: "Ada" }, settings: { paper_size: "A4", orientation: "1" } });
  });
});

describe("apitemplate/create-image@1", () => {
  const input = { templateId: "t2", overrides: [ { name: "title", text: "Hello" } ] };

  test("POST /v2/create-image: what it sends and what it answers", async () => {
    const out = await createImage(input as any, ctx());
    expect(out).toEqual({ url: "https://x/1.jpg", pngUrl: "https://x/1.png", ref: "r2" } as any);
    fits(out, createImageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/create-image");
    expect(Object.fromEntries(req.query)).toEqual({ template_id: "t2" });
    expect(req.body).toEqual({ overrides: [ { name: "title", text: "Hello" } ] });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [createPdf, { templateId: "t1", data: { name: "Ada" } }, createPdfContract, "/v2/create-pdf"],
  [createPdfFromHtml, { html: "<h1>{{name}}</h1>", data: { name: "Ada" } }, createPdfFromHtmlContract, "/v2/create-pdf-from-html"],
  [createImage, { templateId: "t2", overrides: [ { name: "title", text: "Hello" } ] }, createImageContract, "/v2/create-image"],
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
    const e: any = await run(input, ctx({ connections: { apitemplate: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
