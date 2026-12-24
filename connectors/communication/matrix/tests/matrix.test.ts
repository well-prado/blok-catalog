// The matrix nodes against the fake Matrix: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import sendMessage from "../nodes/v1/matrix/send-message/send-message";
import sendMessageContract from "../nodes/v1/matrix/send-message/send-message.contract.json";
import listMessages from "../nodes/v1/matrix/list-messages/list-messages";
import listMessagesContract from "../nodes/v1/matrix/list-messages/list-messages.contract.json";
import joinRoom from "../nodes/v1/matrix/join-room/join-room";
import joinRoomContract from "../nodes/v1/matrix/join-room/join-room.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { accessToken: "fake-matrix-accesstoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { matrix: { ...conn, url: fake.url } },
  ...over,
});

describe("matrix/send-message@1", () => {
  const input = { channel: "!r1:example.org", text: "Deployed", html: "<b>Deployed</b>", threadId: "$e0" };

  test("PUT /_matrix/client/v3/rooms/!r1%3Aexample.org/send/m.room.message/run_1%3Astep: what it sends and what it answers", async () => {
    const out = await sendMessage(input as any, ctx());
    expect(out).toEqual({ id: "$e1", provider: "matrix" } as any);
    fits(out, sendMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/_matrix/client/v3/rooms/!r1%3Aexample.org/send/m.room.message/run_1%3Astep");
    expect(req.body).toEqual({ msgtype: "m.text", body: "Deployed", format: "org.matrix.custom.html", formatted_body: "<b>Deployed</b>", "m.relates_to": { rel_type: "m.thread", event_id: "$e0" } });
  });
});

describe("matrix/list-messages@1", () => {
  const input = { room: "!r1:example.org" };

  test("GET /_matrix/client/v3/rooms/!r1%3Aexample.org/messages: what it sends and what it answers", async () => {
    const out = await listMessages(input as any, ctx());
    expect(out).toEqual({ messages: [ { id: "$e1", sender: "@ada:example.org", text: "Hi", sentAt: 1767225600000 } ], next: "b" } as any);
    fits(out, listMessagesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/_matrix/client/v3/rooms/!r1%3Aexample.org/messages");
    expect(Object.fromEntries(req.query)).toEqual({ dir: "b", limit: "25" });
  });
});

describe("matrix/join-room@1", () => {
  const input = { room: "#ops:example.org" };

  test("POST /_matrix/client/v3/join/%23ops%3Aexample.org: what it sends and what it answers", async () => {
    const out = await joinRoom(input as any, ctx());
    expect(out).toEqual({ roomId: "!r1:example.org" } as any);
    fits(out, joinRoomContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/_matrix/client/v3/join/%23ops%3Aexample.org");
    expect(req.body).toEqual({});
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendMessage, { channel: "!r1:example.org", text: "Deployed", html: "<b>Deployed</b>", threadId: "$e0" }, sendMessageContract, "/_matrix/client/v3/rooms/!r1%3Aexample.org/send/m.room.message/run_1%3Astep"],
  [listMessages, { room: "!r1:example.org" }, listMessagesContract, "/_matrix/client/v3/rooms/!r1%3Aexample.org/messages"],
  [joinRoom, { room: "#ops:example.org" }, joinRoomContract, "/_matrix/client/v3/join/%23ops%3Aexample.org"],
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
    const e: any = await run(input, ctx({ connections: { matrix: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
