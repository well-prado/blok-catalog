// The replicate nodes against the fake Replicate: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import startRun from "../nodes/v1/replicate/start-run/start-run";
import startRunContract from "../nodes/v1/replicate/start-run/start-run.contract.json";
import getRun from "../nodes/v1/replicate/get-run/get-run";
import getRunContract from "../nodes/v1/replicate/get-run/get-run.contract.json";
import cancelRun from "../nodes/v1/replicate/cancel-run/cancel-run";
import cancelRunContract from "../nodes/v1/replicate/cancel-run/cancel-run.contract.json";
import verifyWebhook from "../nodes/v1/replicate/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/replicate/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiToken: "fake-replicate-apitoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { replicate: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("replicate/start-run@1", () => {
  const input = { model: "black-forest-labs/flux-schnell", input: { prompt: "a cat" }, waitSeconds: 30, maxSeconds: 120, webhookUrl: "https://app.example.com/replicate" };

  test("POST /predictions: what it sends and what it answers", async () => {
    const out = await startRun(input as any, ctx());
    expect(out).toEqual({ status: "started", runId: "p1", state: "running", output: null, error: null } as any);
    fits(out, startRunContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/predictions");
    expect(req.body).toEqual({ version: "black-forest-labs/flux-schnell", input: { prompt: "a cat" }, webhook: "https://app.example.com/replicate", webhook_events_filter: [ "completed" ] });
    expect(req.headers.get("prefer")).toBe("wait=30");
    expect(req.headers.get("cancel-after")).toBe("120s");
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await startRun(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, startRunContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("replicate/get-run@1", () => {
  const input = { runId: "p1" };

  test("GET /predictions/p1: what it sends and what it answers", async () => {
    const out = await getRun(input as any, ctx());
    expect(out).toEqual({ runId: "p1", state: "succeeded", output: [ "https://replicate.delivery/a.png" ], error: null } as any);
    fits(out, getRunContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/predictions/p1");
  });
});

describe("replicate/cancel-run@1", () => {
  const input = { runId: "p1" };

  test("POST /predictions/p1/cancel: what it sends and what it answers", async () => {
    const out = await cancelRun(input as any, ctx());
    expect(out).toEqual({ runId: "p1", state: "canceled", output: null, error: null } as any);
    fits(out, cancelRunContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/predictions/p1/cancel");
  });
});

describe("replicate/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ now: 1770000005000, connections: { replicate: { webhookSecret: "whsec_ZmFrZS1ob29r" } }, ...over });
  const input = {"signature":"v1,YGv27isXmMLEFhTZIzJrxGW7kIyhyyatix14OeagXEw=","timestamp":"1770000000","id":"msg_1","body":"{\"id\":\"p1\",\"status\":\"succeeded\",\"output\":[\"https://replicate.delivery/a.png\"],\"error\":null}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"eventId":"msg_1","runId":"p1","state":"succeeded","output":["https://replicate.delivery/a.png"],"error":null} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another body, another signature, an old one: invalid_signature", async () => {
    const code = (over: object, c = hookCtx()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, { secret: "whsec_ZmFrZS1ob29r" }).then((e) => e.code);
    expect(await code({ body: `${input.body} ` })).toBe("invalid_signature");
    expect(await code({ signature: "nope" })).toBe("invalid_signature");
    expect(await code({}, hookCtx({ now: 1770000605000 }))).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx()).catch((e) => e);
    expect(e.message).toContain("webhookSecret");
    expect(e.code).toBeUndefined();
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [startRun, { model: "black-forest-labs/flux-schnell", input: { prompt: "a cat" }, waitSeconds: 30, maxSeconds: 120, webhookUrl: "https://app.example.com/replicate" }, startRunContract, "/predictions"],
  [getRun, { runId: "p1" }, getRunContract, "/predictions/p1"],
  [cancelRun, { runId: "p1" }, cancelRunContract, "/predictions/p1/cancel"],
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
    const e: any = await run(input, ctx({ connections: { replicate: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
