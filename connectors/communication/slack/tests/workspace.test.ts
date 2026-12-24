// The slack nodes against the fake Slack: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/workspace";
import listMessages from "../nodes/v1/slack/list-messages/list-messages";
import listMessagesContract from "../nodes/v1/slack/list-messages/list-messages.contract.json";
import listReplies from "../nodes/v1/slack/list-replies/list-replies";
import listRepliesContract from "../nodes/v1/slack/list-replies/list-replies.contract.json";
import deleteMessage from "../nodes/v1/slack/delete-message/delete-message";
import deleteMessageContract from "../nodes/v1/slack/delete-message/delete-message.contract.json";
import addReaction from "../nodes/v1/slack/add-reaction/add-reaction";
import addReactionContract from "../nodes/v1/slack/add-reaction/add-reaction.contract.json";
import listChannels from "../nodes/v1/slack/list-channels/list-channels";
import listChannelsContract from "../nodes/v1/slack/list-channels/list-channels.contract.json";
import createChannel from "../nodes/v1/slack/create-channel/create-channel";
import createChannelContract from "../nodes/v1/slack/create-channel/create-channel.contract.json";
import inviteUser from "../nodes/v1/slack/invite-user/invite-user";
import inviteUserContract from "../nodes/v1/slack/invite-user/invite-user.contract.json";
import getUser from "../nodes/v1/slack/get-user/get-user";
import getUserContract from "../nodes/v1/slack/get-user/get-user.contract.json";
import listUsers from "../nodes/v1/slack/list-users/list-users";
import listUsersContract from "../nodes/v1/slack/list-users/list-users.contract.json";
import uploadFile from "../nodes/v1/slack/upload-file/upload-file";
import uploadFileContract from "../nodes/v1/slack/upload-file/upload-file.contract.json";
import verifyWebhook from "../nodes/v1/slack/verify-webhook/verify-webhook";
import verifyWebhookContract from "../nodes/v1/slack/verify-webhook/verify-webhook.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { botToken: "fake-slack-bottoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { slack: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("slack/list-messages@1", () => {
  const input = { channel: "C1", oldest: "1699999999" };

  test("GET /conversations.history: what it sends and what it answers", async () => {
    const out = await listMessages(input as any, ctx());
    expect(out).toEqual({ messages: [ { ts: "1700000000.000100", user: "U1", text: "hello", threadTs: "1700000000.000100", replyCount: 2, botId: null, type: "message" } ], nextCursor: "abc" } as any);
    fits(out, listMessagesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/conversations.history");
    expect(Object.fromEntries(req.query)).toEqual({ channel: "C1", oldest: "1699999999", limit: "100" });
  });

  test("a 200 that says ok: false is a refusal, by its word", async () => {
    for (const [error, code] of [["channel_not_found", "not_found"], ["not_in_channel", "forbidden"], ["invalid_auth", "unauthorized"], ["ratelimited", "rate_limited"], ["fatal_error", "upstream_unavailable"]]) {
      fake.script({ path: "/conversations.history", status: 200, body: { ok: false, error } });
      expect((await failure(listMessages(input, ctx()), listMessagesContract, conn)).code).toBe(code!);
    }
  });
});

describe("slack/list-replies@1", () => {
  const input = { channel: "C1", threadTs: "1700000000.000100" };

  test("GET /conversations.replies: what it sends and what it answers", async () => {
    const out = await listReplies(input as any, ctx());
    expect(out).toEqual({ messages: [ { ts: "1700000000.000100", user: "U1", text: "hello", threadTs: "1700000000.000100", replyCount: 2, botId: null, type: "message" } ], nextCursor: null } as any);
    fits(out, listRepliesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/conversations.replies");
    expect(Object.fromEntries(req.query)).toEqual({ channel: "C1", ts: "1700000000.000100", limit: "100" });
  });
});

describe("slack/delete-message@1", () => {
  const input = { channel: "C1", ts: "1700000000.000100" };

  test("POST /chat.delete: what it sends and what it answers", async () => {
    const out = await deleteMessage(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/chat.delete");
    expect(req.body).toEqual({ channel: "C1", ts: "1700000000.000100" });
  });

  test("already gone: not deleted, no error", async () => {
    fake.script({ path: "/chat.delete", status: 200, body: { ok: false, error: "message_not_found" } });
    expect(await deleteMessage(input, ctx())).toEqual({ deleted: false });
  });
});

describe("slack/add-reaction@1", () => {
  const input = { channel: "C1", ts: "1700000000.000100", emoji: ":eyes:" };

  test("POST /reactions.add: what it sends and what it answers", async () => {
    const out = await addReaction(input as any, ctx());
    expect(out).toEqual({ added: true } as any);
    fits(out, addReactionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/reactions.add");
    expect(req.body).toEqual({ channel: "C1", timestamp: "1700000000.000100", name: "eyes" });
  });

  test("reacted already: no error", async () => {
    fake.script({ path: "/reactions.add", status: 200, body: { ok: false, error: "already_reacted" } });
    expect(await addReaction(input, ctx())).toEqual({ added: false });
  });
});

describe("slack/list-channels@1", () => {
  const input = { types: [ "public_channel", "private_channel" ] };

  test("GET /conversations.list: what it sends and what it answers", async () => {
    const out = await listChannels(input as any, ctx());
    expect(out).toEqual({ channels: [ { id: "C1", name: "general", isPrivate: false, isArchived: false, isMember: true, topic: "news", members: 4 } ], nextCursor: null } as any);
    fits(out, listChannelsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/conversations.list");
    expect(Object.fromEntries(req.query)).toEqual({ types: "public_channel,private_channel", exclude_archived: "true", limit: "200" });
  });
});

describe("slack/create-channel@1", () => {
  const input = { name: "launch-2027" };

  test("POST /conversations.create: what it sends and what it answers", async () => {
    const out = await createChannel(input as any, ctx());
    expect(out).toEqual({ status: "created", channelId: "C9", name: "launch-2027" } as any);
    fits(out, createChannelContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/conversations.create");
    expect(req.body).toEqual({ name: "launch-2027" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createChannel(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createChannelContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("a taken name: conflict", async () => {
    fake.script({ path: "/conversations.create", status: 200, body: { ok: false, error: "name_taken" } });
    expect((await failure(createChannel(input, ctx()), createChannelContract, conn)).code).toBe("conflict");
  });
});

describe("slack/invite-user@1", () => {
  const input = { channel: "C1", userId: "U1" };

  test("POST /conversations.invite: what it sends and what it answers", async () => {
    const out = await inviteUser(input as any, ctx());
    expect(out).toEqual({ invited: true } as any);
    fits(out, inviteUserContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/conversations.invite");
    expect(req.body).toEqual({ channel: "C1", users: "U1" });
  });

  test("already in the channel: no error", async () => {
    fake.script({ path: "/conversations.invite", status: 200, body: { ok: false, error: "already_in_channel" } });
    expect(await inviteUser(input, ctx())).toEqual({ invited: false });
  });
});

describe("slack/get-user@1", () => {
  const input = { email: "ada@example.com" };

  test("GET /users.lookupByEmail: what it sends and what it answers", async () => {
    const out = await getUser(input as any, ctx());
    expect(out).toEqual({ user: { id: "U1", name: "ada", realName: "Ada L", email: "ada@example.com", isBot: false, deleted: false, timezone: "America/Sao_Paulo" } } as any);
    fits(out, getUserContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/users.lookupByEmail");
    expect(Object.fromEntries(req.query)).toEqual({ email: "ada@example.com" });
  });

  test("by id; nobody with that email is not_found", async () => {
    expect((await getUser({ userId: "U1" }, ctx())).user.name).toBe("ada");
    expect(fake.requests[0]!.query.get("user")).toBe("U1");
    fake.script({ path: "/users.lookupByEmail", status: 200, body: { ok: false, error: "users_not_found" } });
    expect((await failure(getUser(input, ctx()), getUserContract, conn)).code).toBe("not_found");
  });
});

describe("slack/list-users@1", () => {
  const input = { limit: 50 };

  test("GET /users.list: what it sends and what it answers", async () => {
    const out = await listUsers(input as any, ctx());
    expect(out).toEqual({ users: [ { id: "U1", name: "ada", realName: "Ada L", email: "ada@example.com", isBot: false, deleted: false, timezone: "America/Sao_Paulo" } ], nextCursor: null } as any);
    fits(out, listUsersContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/users.list");
    expect(Object.fromEntries(req.query)).toEqual({ limit: "50" });
  });
});

describe("slack/upload-file@1", () => {
  const input = { channel: "C1", filename: "a.txt", contentBase64: "aGk=", comment: "The report" };

  test("POST /files.completeUploadExternal: what it sends and what it answers", async () => {
    const out = await uploadFile(input as any, ctx());
    expect(out).toEqual({ status: "sent", fileId: "F1" } as any);
    fits(out, uploadFileContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/files.completeUploadExternal");
    expect(req.body).toEqual({ files: [ { id: "F1", title: "a.txt" } ], channel_id: "C1", initial_comment: "The report" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await uploadFile(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, uploadFileContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("the address is asked for the file's size, then the bytes go there", async () => {
    await uploadFile(input, ctx());
    expect(Object.fromEntries(fake.requests[0]!.query)).toEqual({ filename: "a.txt", length: "2" });
    expect([fake.requests[1]!.path, String(fake.requests[1]!.body)]).toEqual(["/upload/v1/abc", "hi"]);
  });
});

describe("slack/verify-webhook@1", () => {
  const hookCtx = (over = {}) => ctx({ now: 1770000005000, connections: { slack: { signingSecret: "fake-hook-secret" } }, ...over });
  const input = {"signature":"v0=5db95c4c8094658962b99accadde588e5fb71dfdd3b78f5b026e47e1c6e6d322","timestamp":"1770000000","body":"{\"type\":\"event_callback\",\"event_id\":\"Ev1\",\"event\":{\"type\":\"app_mention\",\"text\":\"hi\"}}"};

  test("a signed body: the event", async () => {
    const out = await verifyWebhook(input, hookCtx());
    expect(out).toEqual({"type":"app_mention","event":{"type":"event_callback","event_id":"Ev1","event":{"type":"app_mention","text":"hi"}},"challenge":null} as any);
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
    expect(e.message).toContain("signingSecret");
    expect(e.code).toBeUndefined();
  });

  test("a slash command, a button and the address check", async () => {
    const run = (body: string, signature: string) => verifyWebhook({ ...input, body, signature }, hookCtx());
    expect((await run("command=%2Fdeploy&text=api", "v0=89be24f9b13717cd489bb5f475711c6e38de6164bda13c9efb2ef7b8444d4cf1")).type).toBe("slash_command");
    expect((await run("payload=%7B%22type%22%3A%22block_actions%22%7D", "v0=bbd51c1fc9bbe28a9df5bf901a77837cd556618b65ec859f4d9f2ab842f3dfe3")).type).toBe("block_actions");
    expect((await run('{"type":"url_verification","challenge":"abc"}', "v0=33bcc84045a323e6095c8cc3a7a77f6a075ffdd2339ad2fffce336658911c0cd")).challenge).toBe("abc");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listMessages, { channel: "C1", oldest: "1699999999" }, listMessagesContract, "/conversations.history"],
  [listReplies, { channel: "C1", threadTs: "1700000000.000100" }, listRepliesContract, "/conversations.replies"],
  [deleteMessage, { channel: "C1", ts: "1700000000.000100" }, deleteMessageContract, "/chat.delete"],
  [addReaction, { channel: "C1", ts: "1700000000.000100", emoji: ":eyes:" }, addReactionContract, "/reactions.add"],
  [listChannels, { types: [ "public_channel", "private_channel" ] }, listChannelsContract, "/conversations.list"],
  [createChannel, { name: "launch-2027" }, createChannelContract, "/conversations.create"],
  [inviteUser, { channel: "C1", userId: "U1" }, inviteUserContract, "/conversations.invite"],
  [getUser, { email: "ada@example.com" }, getUserContract, "/users.lookupByEmail"],
  [listUsers, { limit: 50 }, listUsersContract, "/users.list"],
  [uploadFile, { channel: "C1", filename: "a.txt", contentBase64: "aGk=", comment: "The report" }, uploadFileContract, "/files.completeUploadExternal"],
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
    const e: any = await run(input, ctx({ connections: { slack: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
