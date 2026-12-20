// openai/moderate@1 against the fake OpenAI API: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_KEY, HARMFUL, MODERATION_CATEGORIES, UNKNOWN_MODEL, startFakeOpenAI } from "../fake/server";
import contract from "../nodes/v1/openai/moderate/moderate.contract.json";
import execute from "../nodes/v1/openai/moderate/moderate";

const fake = startFakeOpenAI();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const IMAGE = Buffer.from("PNG-fake").toString("base64");
const conn = (over: Record<string, unknown> = {}) => ({ openai: { apiKey: FAKE_KEY, apiBase: `${fake.url}/v1`, ...over } });
const ctx = (over: Record<string, unknown> = {}) => ({ runId: "run_1", stepKey: "run_1:check", attempt: 1, stepStarts: 1, connections: conn(), ...over });

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(e.retryable).toBe(contract.retryable.includes(e.code));
  expect(String(e.message)).not.toContain(FAKE_KEY);
  return e as Error & { code: string };
}

test("a harmless text: not flagged, every documented category scored, sent as a string to omni-moderation-latest", async () => {
  const out = await execute({ text: "hello there" }, ctx());
  expect(out.flagged).toBe(false);
  expect(out.categories).toEqual([]);
  expect(Object.keys(out.scores).sort()).toEqual(Object.keys(contract.output.properties.scores.properties).sort());
  expect(Object.keys(out.scores)).toHaveLength(MODERATION_CATEGORIES.length);
  expect(out.scores.selfHarmIntent).toBe(0.0012);
  const req = fake.requests[0]!;
  expect(req).toMatchObject({ method: "POST", path: "/v1/moderations", body: { model: "omni-moderation-latest", input: "hello there" } });
  expect(req.headers.get("authorization")).toBe(`Bearer ${FAKE_KEY}`);
});

test("a harmful text: flagged, with the flagged categories in camelCase", async () => {
  const out = await execute({ text: HARMFUL }, ctx());
  expect(out.flagged).toBe(true);
  expect(out.categories.sort()).toEqual(["harassmentThreatening", "violence"]);
  expect(out.scores.violence).toBe(0.91);
});

test("text and an image go as one multimodal input, the image as a data URL", async () => {
  await execute({ text: "caption", imageBase64: IMAGE, imageContentType: "image/jpeg" }, ctx());
  expect(fake.requests[0]!.body.input).toEqual([
    { type: "text", text: "caption" },
    { type: "image_url", image_url: { url: `data:image/jpeg;base64,${IMAGE}` } },
  ]);
});

test("an image alone; several results are merged, the worst wins; unknown categories score nothing", async () => {
  fake.script({
    path: "/v1/moderations",
    body: {
      results: [
        { flagged: false, categories: { hate: false }, category_scores: { hate: 0.1, "new/thing": 0.5 } },
        { flagged: true, categories: { "self-harm/intent": true, hate: false }, category_scores: { hate: 0.3, "self-harm/intent": 0.8 } },
      ],
    },
  });
  const out = await execute({ imageBase64: IMAGE }, ctx());
  expect(out).toEqual({ flagged: true, categories: ["selfHarmIntent"], scores: { hate: 0.3, selfHarmIntent: 0.8 } });
  expect(fake.requests[0]!.body.input).toEqual([{ type: "image_url", image_url: { url: `data:image/png;base64,${IMAGE}` } }]);
});

describe("refused before any request", () => {
  const nothingSent = async (input: any, c = ctx()) => {
    const e = await failure(execute(input, c));
    expect(fake.requests).toHaveLength(0);
    return e;
  };
  test("neither text nor image: invalid_input", async () => expect((await nothingSent({})).code).toBe("invalid_input"));
  test("an image that is not base64: invalid_input", async () => expect((await nothingSent({ imageBase64: "not base64!" })).code).toBe("invalid_input"));
  test("an image type OpenAI does not read: invalid_input", async () =>
    expect((await nothingSent({ imageBase64: IMAGE, imageContentType: "image/tiff" })).code).toBe("invalid_input"));
  test("no apiKey: unauthorized", async () =>
    expect((await nothingSent({ text: "hi" }, ctx({ connections: conn({ apiKey: undefined }) }))).code).toBe("unauthorized"));
});

describe("errors", () => {
  const scripted = async (status: number, type: string, code: string | null = null) => {
    fake.script({ path: "/v1/moderations", status, body: { error: { message: "said by OpenAI", type, param: null, code } } });
    return failure(execute({ text: "hi" }, ctx()));
  };
  test("400: invalid_input", async () => expect((await scripted(400, "invalid_request_error")).code).toBe("invalid_input"));
  test("a wrong key: unauthorized", async () =>
    expect((await failure(execute({ text: "hi" }, ctx({ connections: conn({ apiKey: "sk-wrong" }) })))).code).toBe("unauthorized"));
  test("403: forbidden", async () => expect((await scripted(403, "invalid_request_error")).code).toBe("forbidden"));
  test("an unknown model: not_found", async () => expect((await failure(execute({ text: "hi", model: UNKNOWN_MODEL }, ctx()))).code).toBe("not_found"));
  test("409: conflict", async () => expect((await scripted(409, "invalid_request_error")).code).toBe("conflict"));
  test("429 quota: quota_exceeded", async () => expect((await scripted(429, "insufficient_quota", "insufficient_quota")).code).toBe("quota_exceeded"));
  test("429: rate_limited", async () => expect((await scripted(429, "requests", "rate_limit_exceeded")).code).toBe("rate_limited"));
  test("a 5xx: upstream_unavailable", async () => expect((await scripted(500, "server_error")).code).toBe("upstream_unavailable"));
  test("a 200 without results: upstream_unavailable", async () => {
    fake.script({ path: "/v1/moderations", body: { results: [] } });
    expect((await failure(execute({ text: "hi" }, ctx()))).code).toBe("upstream_unavailable");
  });
  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: "/v1/moderations", drop: true });
    expect((await failure(execute({ text: "hi" }, ctx()))).code).toBe("upstream_unavailable");
  });
  test("nothing listening: upstream_unavailable", async () => {
    const down = ctx({ connections: conn({ apiBase: "http://127.0.0.1:1/v1" }) });
    expect((await failure(execute({ text: "hi" }, down))).code).toBe("upstream_unavailable");
  });
});
