// The getstream nodes against the fake Stream Chat: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import sendMessage from "../nodes/v1/getstream/send-message/send-message";
import sendMessageContract from "../nodes/v1/getstream/send-message/send-message.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = {apiKey: "app-key", apiSecret: "fake-stream-secret"};
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { getstream: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("getstream/send-message@1", () => {
  const input = {channelId: "order-42", userId: "support", text: "Your order shipped"};

  test("POST /channels/messaging/order-42/message: what it sends and what it answers", async () => {
    const out = await sendMessage(input as any, ctx());
    expect(out).toEqual({status: "sent", id: "run_1:step"} as any);
    fits(out, sendMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/channels/messaging/order-42/message");
    expect(Object.fromEntries(req.query)).toEqual({api_key: "app-key"});
    expect(req.body).toEqual({message: {id: "run_1:step", text: "Your order shipped", user_id: "support"}});
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendMessage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendMessageContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("another channel type, a reply, and fields of one's own that cannot replace the message's", async () => {
    await sendMessage({ channelType: "team", channelId: "order-42", userId: "support", text: "Hi", parentId: "m0", silent: true, skipPush: true, attachments: [{ type: "image" }], custom: { orderId: 42, user_id: "root" } }, ctx());
    expect(fake.requests.at(-1)!.path).toBe("/channels/team/order-42/message");
    expect(fake.requests.at(-1)!.body).toEqual({
      message: { orderId: 42, id: "run_1:step", text: "Hi", user_id: "support", parent_id: "m0", silent: true, attachments: [{ type: "image" }] }, skip_push: true,
    });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendMessage, {channelId: "order-42", userId: "support", text: "Your order shipped"}, sendMessageContract, "/channels/messaging/order-42/message"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [422, "invalid_input"],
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
    const e = await failure(run(input, ctx()), contract, conn);
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).not.toContain("fake-");
  });

  test("a wrong credential: unauthorized", async () => {
    const wrong = { getstream: { ...conn, apiSecret: "fake-wrong", apiBase: fake.url } };
    expect((await failure(run(input, ctx({ connections: wrong })), contract, conn)).code).toBe("unauthorized");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { getstream: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
