// The vapi nodes against the fake Vapi: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import startCall from "../nodes/v1/vapi/start-call/start-call";
import startCallContract from "../nodes/v1/vapi/start-call/start-call.contract.json";
import getCall from "../nodes/v1/vapi/get-call/get-call";
import getCallContract from "../nodes/v1/vapi/get-call/get-call.contract.json";
import listCalls from "../nodes/v1/vapi/list-calls/list-calls";
import listCallsContract from "../nodes/v1/vapi/list-calls/list-calls.contract.json";
import listAssistants from "../nodes/v1/vapi/list-assistants/list-assistants";
import listAssistantsContract from "../nodes/v1/vapi/list-assistants/list-assistants.contract.json";
import verifyWebhook from "../nodes/v1/vapi/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/vapi/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-vapi-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { vapi: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("vapi/start-call@1", () => {
  const input = { assistantId: "a1", phoneNumberId: "p1", to: "+5511999999999", variables: { nome: "Ana" }, scheduledAt: "2026-02-01T13:00:00Z" };

  test("POST /call: what it sends and what it answers", async () => {
    const out = await startCall(input as any, ctx());
    expect(out).toEqual({ status: "started", callId: "c1" } as any);
    fits(out, startCallContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/call");
    expect(req.body).toEqual({ assistantId: "a1", phoneNumberId: "p1", customer: { number: "+5511999999999" }, assistantOverrides: { variableValues: { nome: "Ana" } }, schedulePlan: { earliestAt: "2026-02-01T13:00:00Z" } });
  });

  test("a step that has started before sends nothing: maybe_started", async () => {
    const out = await startCall(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_started");
    fits(out, startCallContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("vapi/get-call@1", () => {
  const input = { callId: "c1" };

  test("GET /call/c1: what it sends and what it answers", async () => {
    const out = await getCall(input as any, ctx());
    expect(out).toEqual({ callId: "c1", state: "ended", ended: true, endedReason: "customer-ended-call", customerNumber: "+5511999999999", startedAt: "2026-01-01T00:00:00Z", endedAt: "2026-01-01T00:01:00Z", costUsd: 0.05, summary: "Quer comprar", success: "true", transcript: "AI: Oi", recordingUrl: "https://storage.vapi.ai/c1.wav", structuredData: { interested: true } } as any);
    fits(out, getCallContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/call/c1");
  });
});

describe("vapi/list-calls@1", () => {
  const input = { assistantId: "a1", createdAfter: "2026-01-01T00:00:00Z", limit: 5 };

  test("GET /call: what it sends and what it answers", async () => {
    const out = await listCalls(input as any, ctx());
    expect(out).toEqual({ calls: [ { callId: "c1", state: "ended", ended: true, endedReason: "customer-ended-call", customerNumber: "+5511999999999", startedAt: "2026-01-01T00:00:00Z", endedAt: "2026-01-01T00:01:00Z", costUsd: 0.05, summary: null, success: null, transcript: null, recordingUrl: null, structuredData: null, createdAt: "2026-01-01T00:00:00Z" } ] } as any);
    fits(out, listCallsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/call");
    expect(Object.fromEntries(req.query)).toEqual({ assistantId: "a1", createdAtGt: "2026-01-01T00:00:00Z", limit: "5" });
  });
});

describe("vapi/list-assistants@1", () => {
  const input = { limit: 5 };

  test("GET /assistant: what it sends and what it answers", async () => {
    const out = await listAssistants(input as any, ctx());
    expect(out).toEqual({ assistants: [ { assistantId: "a1", name: "Vendas" } ] } as any);
    fits(out, listAssistantsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/assistant");
    expect(Object.fromEntries(req.query)).toEqual({ limit: "5" });
  });
});

describe("vapi/verify-webhook@1", () => {
  const input = {"secret":"fake-hook-secret","body":"{\"message\":{\"type\":\"end-of-call-report\",\"timestamp\":1770000000000,\"endedReason\":\"customer-ended-call\",\"startedAt\":\"2026-01-01T00:00:00Z\",\"endedAt\":\"2026-01-01T00:01:00Z\",\"cost\":0.05,\"call\":{\"id\":\"c1\",\"status\":\"ended\",\"customer\":{\"number\":\"+5511999999999\"}},\"analysis\":{\"summary\":\"Quer comprar\",\"successEvaluation\":\"true\",\"structuredData\":{\"interested\":true}},\"artifact\":{\"transcript\":\"AI: Oi\",\"recordingUrl\":\"https://storage.vapi.ai/c1.wav\"}}}"};
  const hookCtx = () => ctx({ connections: { vapi: { webhookSecret: "fake-hook-secret" } } });

  test("the secret of the connection: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"type":"end-of-call-report","call":{"callId":"c1","state":"ended","ended":true,"endedReason":"customer-ended-call","customerNumber":"+5511999999999","startedAt":"2026-01-01T00:00:00Z","endedAt":"2026-01-01T00:01:00Z","costUsd":0.05,"summary":"Quer comprar","success":"true","transcript":"AI: Oi","recordingUrl":"https://storage.vapi.ai/c1.wav","structuredData":{"interested":true}},"toolCalls":[],"message":{"type":"end-of-call-report","timestamp":1770000000000,"endedReason":"customer-ended-call","startedAt":"2026-01-01T00:00:00Z","endedAt":"2026-01-01T00:01:00Z","cost":0.05,"call":{"id":"c1","status":"ended","customer":{"number":"+5511999999999"}},"analysis":{"summary":"Quer comprar","successEvaluation":"true","structuredData":{"interested":true}},"artifact":{"transcript":"AI: Oi","recordingUrl":"https://storage.vapi.ai/c1.wav"}}} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another secret: invalid_signature", async () => {
    expect((await failure(verifyWebhook({ ...input, secret: "guess" }, hookCtx()), verifyWebhookContract, {})).code).toBe("invalid_signature");
  });

  test("no secret in the connection: a configuration error", async () => {
    const e: any = await verifyWebhook(input, ctx({ connections: {} })).catch((e) => e);
    expect(e.message).toContain("webhookSecret");
    expect(e.code).toBeUndefined();
  });

  test("the tools the assistant calls, their arguments parsed", async () => {
    const body = JSON.stringify({ message: { type: "tool-calls", call: { id: "c1", status: "in-progress" }, toolCallList: [{ id: "t1", type: "function", function: { name: "estoque", arguments: '{"sku":"A1"}' } }, { id: "t2", name: "preco", arguments: { sku: "A1" } }] } });
    const out = await verifyWebhook({ ...input, body }, hookCtx());
    expect(out.toolCalls).toEqual([{ id: "t1", name: "estoque", arguments: { sku: "A1" } }, { id: "t2", name: "preco", arguments: { sku: "A1" } }]);
    expect(out.call).toMatchObject({ callId: "c1", state: "in-progress", ended: false });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [startCall, { assistantId: "a1", phoneNumberId: "p1", to: "+5511999999999", variables: { nome: "Ana" }, scheduledAt: "2026-02-01T13:00:00Z" }, startCallContract, "/call"],
  [getCall, { callId: "c1" }, getCallContract, "/call/c1"],
  [listCalls, { assistantId: "a1", createdAfter: "2026-01-01T00:00:00Z", limit: 5 }, listCallsContract, "/call"],
  [listAssistants, { limit: 5 }, listAssistantsContract, "/assistant"],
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
    const e: any = await run(input, ctx({ connections: { vapi: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
