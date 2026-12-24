// The zulip nodes against the fake Zulip: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import sendMessage from "../nodes/v1/zulip/send-message/send-message";
import sendMessageContract from "../nodes/v1/zulip/send-message/send-message.contract.json";
import listMessages from "../nodes/v1/zulip/list-messages/list-messages";
import listMessagesContract from "../nodes/v1/zulip/list-messages/list-messages.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { email: "fake-zulip-email", apiKey: "fake-zulip-apikey" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { zulip: { ...conn, url: fake.url } },
  ...over,
});

describe("zulip/send-message@1", () => {
  const input = { channel: "ops", topic: "deploys", content: "Done" };

  test("POST /api/v1/messages: what it sends and what it answers", async () => {
    const out = await sendMessage(input as any, ctx());
    expect(out).toEqual({ status: "sent", id: "42" } as any);
    fits(out, sendMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/messages");
    expect(Object.fromEntries(new URLSearchParams(req.body))).toEqual({ type: "stream", to: "ops", topic: "deploys", content: "Done" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendMessage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendMessageContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("to people by id; ids and addresses together: invalid_input", async () => {
    await sendMessage({ users: ["8", "11"], content: "Hi" }, ctx());
    expect(new URLSearchParams(fake.requests[0]!.body).get("to")).toBe("[8,11]");
    expect((await failure(sendMessage({ users: ["8", "ada@example.com"], content: "Hi" }, ctx()), sendMessageContract, conn)).code).toBe("invalid_input");
  });

  test("a channel that does not exist: not_found", async () => {
    fake.script({ path: "/api/v1/messages", status: 400, body: { result: "error", msg: "Channel 'nope' does not exist", code: "STREAM_DOES_NOT_EXIST", stream: "nope" } });
    expect((await failure(sendMessage(input, ctx()), sendMessageContract, conn)).code).toBe("not_found");
  });

  test("to people", async () => {
    await sendMessage({ users: ["ada@example.com"], content: "Hi" }, ctx());
    expect(Object.fromEntries(new URLSearchParams(fake.requests[0]!.body))).toEqual({ type: "private", to: '["ada@example.com"]', content: "Hi" });
  });
});

describe("zulip/list-messages@1", () => {
  const input = { channel: "ops", topic: "deploys", limit: 1 };

  test("GET /api/v1/messages: what it sends and what it answers", async () => {
    const out = await listMessages(input as any, ctx());
    expect(out).toEqual({ messages: [ { id: "42", sender: "Ada", topic: "deploys", content: "Done", sentAt: 1767225600 } ] } as any);
    fits(out, listMessagesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v1/messages");
    expect(Object.fromEntries(req.query)).toEqual({ anchor: "newest", include_anchor: "true", num_before: "1", num_after: "0", apply_markdown: "false", narrow: "[{\"operator\":\"stream\",\"operand\":\"ops\"},{\"operator\":\"topic\",\"operand\":\"deploys\"}]" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendMessage, { channel: "ops", topic: "deploys", content: "Done" }, sendMessageContract, "/api/v1/messages"],
  [listMessages, { channel: "ops", topic: "deploys", limit: 1 }, listMessagesContract, "/api/v1/messages"],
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
    const e: any = await run(input, ctx({ connections: { zulip: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
