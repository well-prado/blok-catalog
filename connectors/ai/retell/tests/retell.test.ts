// The retell nodes against the fake Retell AI: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import startCall from "../nodes/v1/retell/start-call/start-call";
import startCallContract from "../nodes/v1/retell/start-call/start-call.contract.json";
import createWebCall from "../nodes/v1/retell/create-web-call/create-web-call";
import createWebCallContract from "../nodes/v1/retell/create-web-call/create-web-call.contract.json";
import getCall from "../nodes/v1/retell/get-call/get-call";
import getCallContract from "../nodes/v1/retell/get-call/get-call.contract.json";
import listCalls from "../nodes/v1/retell/list-calls/list-calls";
import listCallsContract from "../nodes/v1/retell/list-calls/list-calls.contract.json";
import stopCall from "../nodes/v1/retell/stop-call/stop-call";
import stopCallContract from "../nodes/v1/retell/stop-call/stop-call.contract.json";
import listAgents from "../nodes/v1/retell/list-agents/list-agents";
import listAgentsContract from "../nodes/v1/retell/list-agents/list-agents.contract.json";
import verifyWebhook from "../nodes/v1/retell/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/retell/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { apiKey: "fake-retell-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { retell: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("retell/start-call@1", () => {
  const input = { from: "+15551230000", to: "+5511999999999", variables: { nome: "Ana" }, metadata: { order: "1" } };

  test("POST /v2/create-phone-call: what it sends and what it answers", async () => {
    const out = await startCall(input as any, ctx());
    expect(out).toEqual({ status: "started", callId: "c1" } as any);
    fits(out, startCallContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/create-phone-call");
    expect(req.body).toEqual({ idempotency_key: "86dbfae4c92cd3869c30e7e9d16259184083ca5c7404c942c5e2c294db84f6c5", from_number: "+15551230000", to_number: "+5511999999999", retell_llm_dynamic_variables: { nome: "Ana" }, metadata: { order: "1" } });
  });
});

describe("retell/create-web-call@1", () => {
  const input = { agentId: "ag1" };

  test("POST /v3/create-web-call: what it sends and what it answers", async () => {
    const out = await createWebCall(input as any, ctx());
    expect(out).toEqual({ callId: "c2", accessToken: "t1", expiresAt: "2026-02-02T02:40:00.000Z" } as any);
    fits(out, createWebCallContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v3/create-web-call");
    expect(req.body).toEqual({ agent_id: "ag1" });
  });
});

describe("retell/get-call@1", () => {
  const input = { callId: "c1" };

  test("GET /v2/get-call/c1: what it sends and what it answers", async () => {
    const out = await getCall(input as any, ctx());
    expect(out).toEqual({ callId: "c1", agentId: "ag1", kind: "phone_call", state: "ended", ended: true, direction: "outbound", from: "+15551230000", to: "+5511999999999", startedAt: "2026-02-02T02:40:00.000Z", durationMs: 60000, endedReason: "user_hangup", transcript: "Agent: Oi", recordingUrl: "https://example.com/c1.wav", summary: "Quer comprar", sentiment: "Positive", successful: true, voicemail: false, extracted: { interest: "high" }, metadata: { order: "1" } } as any);
    fits(out, getCallContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/v2/get-call/c1");
  });
});

describe("retell/list-calls@1", () => {
  const input = { agentId: "ag1", states: [ "ended" ], startedAfter: "2026-01-01T00:00:00Z", limit: 5 };

  test("POST /v3/list-calls: what it sends and what it answers", async () => {
    const out = await listCalls(input as any, ctx());
    expect(out).toEqual({ calls: [ { callId: "c1", agentId: "ag1", kind: "phone_call", state: "ended", ended: true, direction: "outbound", from: "+15551230000", to: "+5511999999999", startedAt: "2026-02-02T02:40:00.000Z", durationMs: 60000, endedReason: "user_hangup", transcript: "Agent: Oi", recordingUrl: "https://example.com/c1.wav", summary: "Quer comprar", sentiment: "Positive", successful: true, voicemail: false, extracted: { interest: "high" }, metadata: { order: "1" } } ], nextCursor: "k1" } as any);
    fits(out, listCallsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v3/list-calls");
    expect(req.body).toEqual({ filter_criteria: { agent: [ { agent_id: "ag1" } ], call_status: { type: "enum", op: "in", value: [ "ended" ] }, start_timestamp: { type: "number", op: "gt", value: 1767225600000 } }, sort_order: "descending", limit: 5 });
  });
});

describe("retell/stop-call@1", () => {
  const input = { callId: "c1" };

  test("POST /v2/stop-call/c1: what it sends and what it answers", async () => {
    const out = await stopCall(input as any, ctx());
    expect(out).toEqual({ status: "stopped" } as any);
    fits(out, stopCallContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/stop-call/c1");
  });
});

describe("retell/list-agents@1", () => {
  const input = { limit: 5 };

  test("POST /v2/list-agents: what it sends and what it answers", async () => {
    const out = await listAgents(input as any, ctx());
    expect(out).toEqual({ agents: [ { agentId: "ag1", name: "Vendas", channel: "voice" } ], nextCursor: null } as any);
    fits(out, listAgentsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v2/list-agents");
    expect(Object.fromEntries(req.query)).toEqual({ limit: "5" });
  });
});

describe("retell/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ now: 1770000005000, connections: { retell: { webhookSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"v=1770000000000,d=55ba523d0362618d104f91734e311ec2aa943efb7d20f973083ec7c6a9b97c57","body":"{\"event\":\"call_analyzed\",\"call\":{\"call_type\":\"phone_call\",\"call_id\":\"c1\",\"agent_id\":\"ag1\",\"call_status\":\"ended\",\"direction\":\"outbound\",\"from_number\":\"+15551230000\",\"to_number\":\"+5511999999999\",\"start_timestamp\":1770000000000,\"duration_ms\":60000,\"disconnection_reason\":\"user_hangup\",\"transcript\":\"Agent: Oi\",\"recording_url\":\"https://example.com/c1.wav\",\"call_analysis\":{\"call_summary\":\"Quer comprar\",\"in_voicemail\":false,\"user_sentiment\":\"Positive\",\"call_successful\":true,\"custom_analysis_data\":{\"interest\":\"high\"}},\"metadata\":{\"order\":\"1\"}}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"type":"call_analyzed","call":{"callId":"c1","agentId":"ag1","kind":"phone_call","state":"ended","ended":true,"direction":"outbound","from":"+15551230000","to":"+5511999999999","startedAt":"2026-02-02T02:40:00.000Z","durationMs":60000,"endedReason":"user_hangup","transcript":"Agent: Oi","recordingUrl":"https://example.com/c1.wav","summary":"Quer comprar","sentiment":"Positive","successful":true,"voicemail":false,"extracted":{"interest":"high"},"metadata":{"order":"1"}}} as any);
    fits(out, verifyWebhookContract.output);
  });

  test("another body, another signature, an old one: invalid_signature", async () => {
    const code = (over: object, c = hookCtx()) => failure(verifyWebhook({ ...input, ...over }, c), verifyWebhookContract, { secret: "fake-hook-secret" }).then((e) => e.code);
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
  [startCall, { from: "+15551230000", to: "+5511999999999", variables: { nome: "Ana" }, metadata: { order: "1" } }, startCallContract, "/v2/create-phone-call"],
  [createWebCall, { agentId: "ag1" }, createWebCallContract, "/v3/create-web-call"],
  [getCall, { callId: "c1" }, getCallContract, "/v2/get-call/c1"],
  [listCalls, { agentId: "ag1", states: [ "ended" ], startedAfter: "2026-01-01T00:00:00Z", limit: 5 }, listCallsContract, "/v3/list-calls"],
  [stopCall, { callId: "c1" }, stopCallContract, "/v2/stop-call/c1"],
  [listAgents, { limit: 5 }, listAgentsContract, "/v2/list-agents"],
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
    const e: any = await run(input, ctx({ connections: { retell: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
