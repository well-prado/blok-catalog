// The fal nodes against the fake fal: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import startRun from "../nodes/v1/fal/start-run/start-run";
import startRunContract from "../nodes/v1/fal/start-run/start-run.contract.json";
import getRun from "../nodes/v1/fal/get-run/get-run";
import getRunContract from "../nodes/v1/fal/get-run/get-run.contract.json";
import cancelRun from "../nodes/v1/fal/cancel-run/cancel-run";
import cancelRunContract from "../nodes/v1/fal/cancel-run/cancel-run.contract.json";
import verifyWebhook from "../nodes/v1/fal/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/fal/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-fal-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { fal: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("fal/start-run@1", () => {
  const input = { model: "fal-ai/flux/schnell", input: { prompt: "a cat" }, webhookUrl: "https://app.example.com/fal" };

  test("POST /fal-ai/flux/schnell: what it sends and what it answers", async () => {
    const out = await startRun(input as any, ctx());
    expect(out).toEqual({ status: "started", runId: "r1" } as any);
    fits(out, startRunContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/fal-ai/flux/schnell");
    expect(Object.fromEntries(req.query)).toEqual({ fal_webhook: "https://app.example.com/fal" });
    expect(req.body).toEqual({ prompt: "a cat" });
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await startRun(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, startRunContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("fal/get-run@1", () => {
  const input = { model: "fal-ai/flux/schnell", runId: "r1" };

  test("GET /fal-ai/flux/requests/r1: what it sends and what it answers", async () => {
    const out = await getRun(input as any, ctx());
    expect(out).toEqual({ state: "succeeded", position: null, output: { images: [ { url: "https://fal.media/a.png" } ] }, error: null } as any);
    fits(out, getRunContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/fal-ai/flux/requests/r1");
  });

  test("a run still in the queue, and one that failed", async () => {
    expect(await getRun({ ...input, runId: "r3" }, ctx())).toEqual({ state: "queued", position: 2, output: null, error: null });
    expect(await getRun({ ...input, runId: "r2" }, ctx())).toEqual({ state: "failed", position: null, output: null, error: "Invalid status code: 422" });
  });

  test("the model refused its input: failed, with the reason", async () => {
    fake.script({ path: "/fal-ai/flux/requests/r1", status: 422, body: { detail: [{ loc: ["body", "prompt"], msg: "field required" }] } });
    expect(await getRun(input, ctx())).toMatchObject({ state: "failed", error: "field required" });
  });
});

describe("fal/cancel-run@1", () => {
  const input = { model: "fal-ai/flux/schnell", runId: "r1" };

  test("PUT /fal-ai/flux/requests/r1/cancel: what it sends and what it answers", async () => {
    const out = await cancelRun(input as any, ctx());
    expect(out).toEqual({ state: "canceling" } as any);
    fits(out, cancelRunContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/fal-ai/flux/requests/r1/cancel");
  });

  test("a run that has ended", async () => {
    fake.script({ path: "/fal-ai/flux/requests/r1/cancel", status: 400, body: { status: "ALREADY_COMPLETED" } });
    expect(await cancelRun(input, ctx())).toEqual({ state: "already_ended" });
  });
});

describe("fal/verify-webhook@1", () => {
  const input = {"requestId":"r1","userId":"u1","timestamp":"1770000000","signature":"c9ed55c3f3177cf01725f5d581ef38e47f780f0caa4b5f109fc1ee928c7e91084bc1f292a074559509f69081cb34e2919608cf108246c4b5c680dba7fb6c7c03","body":"{\"request_id\":\"r1\",\"gateway_request_id\":\"r1\",\"status\":\"OK\",\"payload\":{\"images\":[{\"url\":\"https://fal.media/a.png\"}]}}"};
  const at = (over = {}) => ctx({ now: 1770000005000, ...over });

  test("a signed body: the run's result, and the keys asked for once", async () => {
    const out = await verifyWebhook(input, at());
    expect(out).toEqual({ runId: "r1", state: "succeeded", output: { images: [{ url: "https://fal.media/a.png" }] }, error: null });
    fits(out, verifyWebhookContract.output);
    await verifyWebhook(input, at());
    expect(fake.requests.map((r) => r.path)).toEqual(["/.well-known/jwks.json"]);
  });

  test("another body, another signature, an old one: invalid_signature", async () => {
    const code = (over: object, c = at()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, conn).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ signature: "nope" })).toBe("invalid_signature");
    expect(await code({ userId: "u2" })).toBe("invalid_signature");
    expect(await code({}, at({ now: 1770000605000 }))).toBe("invalid_signature");
    expect(await code({ timestamp: "soon" })).toBe("invalid_signature");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [startRun, { model: "fal-ai/flux/schnell", input: { prompt: "a cat" }, webhookUrl: "https://app.example.com/fal" }, startRunContract, "/fal-ai/flux/schnell"],
  [getRun, { model: "fal-ai/flux/schnell", runId: "r1" }, getRunContract, "/fal-ai/flux/requests/r1/status"],
  [cancelRun, { model: "fal-ai/flux/schnell", runId: "r1" }, cancelRunContract, "/fal-ai/flux/requests/r1/cancel"],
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
    const e: any = await run(input, ctx({ connections: { fal: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
