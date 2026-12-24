// The telegram nodes against the fake Telegram: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/chat";
import sendChatAction from "../nodes/v1/telegram/send-chat-action/send-chat-action";
import sendChatActionContract from "../nodes/v1/telegram/send-chat-action/send-chat-action.contract.json";
import sendLocation from "../nodes/v1/telegram/send-location/send-location";
import sendLocationContract from "../nodes/v1/telegram/send-location/send-location.contract.json";
import sendPoll from "../nodes/v1/telegram/send-poll/send-poll";
import sendPollContract from "../nodes/v1/telegram/send-poll/send-poll.contract.json";
import pinMessage from "../nodes/v1/telegram/pin-message/pin-message";
import pinMessageContract from "../nodes/v1/telegram/pin-message/pin-message.contract.json";
import getChatMember from "../nodes/v1/telegram/get-chat-member/get-chat-member";
import getChatMemberContract from "../nodes/v1/telegram/get-chat-member/get-chat-member.contract.json";
import verifyWebhook from "../nodes/v1/telegram/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/telegram/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-telegram-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { telegram: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("telegram/send-chat-action@1", () => {
  const input = { chatId: "42" };

  test("POST /botfake-telegram-token/sendChatAction: what it sends and what it answers", async () => {
    const out = await sendChatAction(input as any, ctx());
    expect(out).toEqual({ shown: true } as any);
    fits(out, sendChatActionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/botfake-telegram-token/sendChatAction");
    expect(req.body).toEqual({ chat_id: "42", action: "typing" });
  });
});

describe("telegram/send-location@1", () => {
  const input = { chatId: "42", latitude: -23.55, longitude: -46.63 };

  test("POST /botfake-telegram-token/sendLocation: what it sends and what it answers", async () => {
    const out = await sendLocation(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageId: 7 } as any);
    fits(out, sendLocationContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/botfake-telegram-token/sendLocation");
    expect(req.body).toEqual({ chat_id: "42", latitude: -23.55, longitude: -46.63 });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendLocation(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendLocationContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("telegram/send-poll@1", () => {
  const input = { chatId: "42", question: "Which day?", options: [ "Mon", "Tue" ], anonymous: false };

  test("POST /botfake-telegram-token/sendPoll: what it sends and what it answers", async () => {
    const out = await sendPoll(input as any, ctx());
    expect(out).toEqual({ status: "sent", messageId: 7, pollId: "900" } as any);
    fits(out, sendPollContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/botfake-telegram-token/sendPoll");
    expect(req.body).toEqual({ chat_id: "42", question: "Which day?", options: [ { text: "Mon" }, { text: "Tue" } ], is_anonymous: false });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendPoll(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendPollContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("telegram/pin-message@1", () => {
  const input = { chatId: "42", messageId: 7, silent: true };

  test("POST /botfake-telegram-token/pinChatMessage: what it sends and what it answers", async () => {
    const out = await pinMessage(input as any, ctx());
    expect(out).toEqual({ pinned: true } as any);
    fits(out, pinMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/botfake-telegram-token/pinChatMessage");
    expect(req.body).toEqual({ chat_id: "42", message_id: 7, disable_notification: true });
  });

  test("pinned: false takes it off", async () => {
    expect(await pinMessage({ chatId: "42", messageId: 7, pinned: false }, ctx())).toEqual({ pinned: false });
    expect(fake.requests[0]!.path).toBe("/botfake-telegram-token/unpinChatMessage");
  });
});

describe("telegram/get-chat-member@1", () => {
  const input = { chatId: "@shop", userId: 5 };

  test("POST /botfake-telegram-token/getChatMember: what it sends and what it answers", async () => {
    const out = await getChatMember(input as any, ctx());
    expect(out).toEqual({ status: "member", isMember: true, firstName: "Ada", username: "ada" } as any);
    fits(out, getChatMemberContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/botfake-telegram-token/getChatMember");
    expect(req.body).toEqual({ chat_id: "@shop", user_id: 5 });
  });
});

describe("telegram/verify-webhook@1", () => {
  const hooked = ctx({ connections: { telegram: { webhookSecret: "fake-hook-secret" } } });

  test("a tapped button: its chat and its data", async () => {
    const update = { update_id: 4, callback_query: { id: "c", data: "buy:7", message: { chat: { id: 42 } } } };
    const out = await verifyWebhook({ secretToken: "fake-hook-secret", body: JSON.stringify(update) }, hooked);
    expect(out).toEqual({ type: "callback_query", updateId: 4, chatId: "42", text: "buy:7", update });
  });

  test("another secret: invalid_signature; not JSON: invalid_input", async () => {
    const code = (secretToken: string, body: string) => failure(verifyWebhook({ secretToken, body }, hooked), verifyWebhookContract, { secret: "fake-hook-secret" }).then((e) => e.code);
    expect(await code("nope", "{}")).toBe("invalid_signature");
    expect(await code("fake-hook-secret", "x")).toBe("invalid_input");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendChatAction, { chatId: "42" }, sendChatActionContract, "/botfake-telegram-token/sendChatAction"],
  [sendLocation, { chatId: "42", latitude: -23.55, longitude: -46.63 }, sendLocationContract, "/botfake-telegram-token/sendLocation"],
  [sendPoll, { chatId: "42", question: "Which day?", options: [ "Mon", "Tue" ], anonymous: false }, sendPollContract, "/botfake-telegram-token/sendPoll"],
  [pinMessage, { chatId: "42", messageId: 7, silent: true }, pinMessageContract, "/botfake-telegram-token/pinChatMessage"],
  [getChatMember, { chatId: "@shop", userId: 5 }, getChatMemberContract, "/botfake-telegram-token/getChatMember"],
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
    const e: any = await run(input, ctx({ connections: { telegram: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
