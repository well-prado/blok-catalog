// The google-slides nodes against the fake the Google Slides API: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import readPresentation from "../nodes/v1/google-slides/read-presentation/read-presentation";
import readPresentationContract from "../nodes/v1/google-slides/read-presentation/read-presentation.contract.json";
import fillTemplate from "../nodes/v1/google-slides/fill-template/fill-template";
import fillTemplateContract from "../nodes/v1/google-slides/fill-template/fill-template.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-google-slides-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { google: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("google-slides/read-presentation@1", () => {
  const input = { presentationId: "p1" };

  test("GET /v1/presentations/p1: what it sends and what it answers", async () => {
    const out = await readPresentation(input as any, ctx());
    expect(out).toEqual({ title: "Demo", slides: [ { id: "s1", text: "Olá" } ], url: "https://docs.google.com/presentation/d/p1/edit" } as any);
    fits(out, readPresentationContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v1/presentations/p1");
  });
});

describe("google-slides/fill-template@1", () => {
  const input = { presentationId: "p1", values: { nome: "Ada" }, images: { logo: "https://example.com/l.png" } };

  test("POST /v1/presentations/p1:batchUpdate: what it sends and what it answers", async () => {
    const out = await fillTemplate(input as any, ctx());
    expect(out).toEqual({ replaced: 2, missing: [ "logo" ] } as any);
    fits(out, fillTemplateContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/presentations/p1:batchUpdate");
    expect(req.body).toEqual({ requests: [ { replaceAllText: { containsText: { text: "{{nome}}", matchCase: true }, replaceText: "Ada" } }, { replaceAllShapesWithImage: { containsText: { text: "{{logo}}", matchCase: true }, imageUrl: "https://example.com/l.png", imageReplaceMethod: "CENTER_INSIDE" } } ] });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [readPresentation, { presentationId: "p1" }, readPresentationContract, "/v1/presentations/p1"],
  [fillTemplate, { presentationId: "p1", values: { nome: "Ada" }, images: { logo: "https://example.com/l.png" } }, fillTemplateContract, "/v1/presentations/p1:batchUpdate"],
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

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { google: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
