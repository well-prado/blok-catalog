// The rocketchat nodes against the fake Rocket.Chat: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import sendMessage from "../nodes/v1/rocketchat/send-message/send-message";
import sendMessageContract from "../nodes/v1/rocketchat/send-message/send-message.contract.json";
import react from "../nodes/v1/rocketchat/react/react";
import reactContract from "../nodes/v1/rocketchat/react/react.contract.json";
import listChannels from "../nodes/v1/rocketchat/list-channels/list-channels";
import listChannelsContract from "../nodes/v1/rocketchat/list-channels/list-channels.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { authToken: "fake-rocketchat-authtoken", userId: "fake-rocketchat-userid" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { rocketchat: { ...conn, url: fake.url } },
  ...over,
});

describe("rocketchat/send-message@1", () => {
  const input = { channel: "#general", text: "Deployed" };

  test("POST /api/v1/chat.postMessage: what it sends and what it answers", async () => {
    const out = await sendMessage(input as any, ctx());
    expect(out).toEqual({ status: "sent", id: "m1", roomId: "r1" } as any);
    fits(out, sendMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/chat.postMessage");
    expect(req.body).toEqual({ channel: "#general", text: "Deployed" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendMessage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendMessageContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("HTTP 200 with success false: provider_rejected", async () => {
    fake.script({ path: "/api/v1/chat.postMessage", body: refusal(200, "not sent") });
    expect((await failure(sendMessage(input, ctx()), sendMessageContract, conn)).code).toBe("provider_rejected");
  });

  test("a channel that does not exist: not_found", async () => {
    fake.script({ path: "/api/v1/chat.postMessage", status: 400, body: { success: false, error: "no such room", errorType: "error-room-not-found" } });
    expect((await failure(sendMessage(input, ctx()), sendMessageContract, conn)).code).toBe("not_found");
  });

  test("the refusals a real server sends with no errorType", async () => {
    for (const [error, code] of [["[invalid-channel]", "not_found"], ["restricted-workspace", "forbidden"]] as const) {
      fake.script({ path: "/api/v1/chat.postMessage", status: 400, body: { success: false, error } });
      expect((await failure(sendMessage(input, ctx()), sendMessageContract, conn)).code).toBe(code);
    }
  });
});

describe("rocketchat/react@1", () => {
  const input = { messageId: "m1", emoji: ":thumbsup:" };

  test("POST /api/v1/chat.react: what it sends and what it answers", async () => {
    const out = await react(input as any, ctx());
    expect(out).toEqual({ reacted: true } as any);
    fits(out, reactContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/chat.react");
    expect(req.body).toEqual({ messageId: "m1", emoji: ":thumbsup:", shouldReact: true });
  });
});

describe("rocketchat/list-channels@1", () => {
  const input = {};

  test("GET /api/v1/channels.list: what it sends and what it answers", async () => {
    const out = await listChannels(input as any, ctx());
    expect(out).toEqual({ channels: [ { id: "r1", name: "general", members: 3, topic: "" } ], total: 1 } as any);
    fits(out, listChannelsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v1/channels.list");
    expect(Object.fromEntries(req.query)).toEqual({ count: "50" });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendMessage, { channel: "#general", text: "Deployed" }, sendMessageContract, "/api/v1/chat.postMessage"],
  [react, { messageId: "m1", emoji: ":thumbsup:" }, reactContract, "/api/v1/chat.react"],
  [listChannels, {}, listChannelsContract, "/api/v1/channels.list"],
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
    const e: any = await run(input, ctx({ connections: { rocketchat: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
