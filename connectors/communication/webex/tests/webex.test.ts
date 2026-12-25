// The webex nodes against the fake Webex: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import sendMessage from "../nodes/v1/webex/send-message/send-message";
import sendMessageContract from "../nodes/v1/webex/send-message/send-message.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = {token: "fake-webex-token"};
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { webex: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("webex/send-message@1", () => {
  const input = {toPersonEmail: "ana@example.com", markdown: "**Disk is full**"};

  test("POST /v1/messages: what it sends and what it answers", async () => {
    const out = await sendMessage(input as any, ctx());
    expect(out).toEqual({status: "sent", id: "msg-1", roomId: "room-1"} as any);
    fits(out, sendMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/v1/messages");
    expect(req.body).toEqual({toPersonEmail: "ana@example.com", markdown: "**Disk is full**"});
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendMessage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendMessageContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test.each([
    ["nobody to send it to", {text: "x"}],
    ["two receivers", {roomId: "r", toPersonId: "p", text: "x"}],
    ["nothing to say", {roomId: "r"}],
  ])("%s: invalid_input, nothing sent", async (_, bad) => {
    expect((await failure(sendMessage(bad as any, ctx()), sendMessageContract, conn)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("a reply with a file and a card", async () => {
    await sendMessage({ roomId: "room-1", parentId: "msg-0", text: "See", fileUrl: "https://x.test/a.pdf", card: { type: "AdaptiveCard" } }, ctx());
    expect(fake.requests.at(-1)!.body).toEqual({
      roomId: "room-1", parentId: "msg-0", text: "See", files: ["https://x.test/a.pdf"],
      attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", content: { type: "AdaptiveCard" } }],
    });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendMessage, {toPersonEmail: "ana@example.com", markdown: "**Disk is full**"}, sendMessageContract, "/v1/messages"],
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
    const wrong = { webex: { ...conn, token: "fake-wrong", apiBase: fake.url } };
    expect((await failure(run(input, ctx({ connections: wrong })), contract, conn)).code).toBe("unauthorized");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { webex: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
