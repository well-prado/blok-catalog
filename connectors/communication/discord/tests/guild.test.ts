// The discord nodes against the fake Discord: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/guild";
import listMessages from "../nodes/v1/discord/list-messages/list-messages";
import listMessagesContract from "../nodes/v1/discord/list-messages/list-messages.contract.json";
import editMessage from "../nodes/v1/discord/edit-message/edit-message";
import editMessageContract from "../nodes/v1/discord/edit-message/edit-message.contract.json";
import deleteMessage from "../nodes/v1/discord/delete-message/delete-message";
import deleteMessageContract from "../nodes/v1/discord/delete-message/delete-message.contract.json";
import addReaction from "../nodes/v1/discord/add-reaction/add-reaction";
import addReactionContract from "../nodes/v1/discord/add-reaction/add-reaction.contract.json";
import createThread from "../nodes/v1/discord/create-thread/create-thread";
import createThreadContract from "../nodes/v1/discord/create-thread/create-thread.contract.json";
import listChannels from "../nodes/v1/discord/list-channels/list-channels";
import listChannelsContract from "../nodes/v1/discord/list-channels/list-channels.contract.json";
import createChannel from "../nodes/v1/discord/create-channel/create-channel";
import createChannelContract from "../nodes/v1/discord/create-channel/create-channel.contract.json";
import findMembers from "../nodes/v1/discord/find-members/find-members";
import findMembersContract from "../nodes/v1/discord/find-members/find-members.contract.json";
import listRoles from "../nodes/v1/discord/list-roles/list-roles";
import listRolesContract from "../nodes/v1/discord/list-roles/list-roles.contract.json";
import setRole from "../nodes/v1/discord/set-role/set-role";
import setRoleContract from "../nodes/v1/discord/set-role/set-role.contract.json";
import verifyInteraction from "../nodes/v1/discord/verify-interaction/verify-interaction";
import verifyInteractionContract from "../nodes/v1/discord/verify-interaction/verify-interaction.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { botToken: "fake-discord-bottoken" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { discord: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("discord/list-messages@1", () => {
  const input = { channelId: "10", limit: 5, after: "9" };

  test("GET /channels/10/messages: what it sends and what it answers", async () => {
    const out = await listMessages(input as any, ctx());
    expect(out).toEqual({ messages: [ { id: "11", channelId: "10", authorId: "5", author: "Ada", isBot: false, content: "hello", attachments: [ { name: "a.png", url: "https://cdn/a.png", size: 3 } ], createdAt: "2026-12-01T00:00:00Z", editedAt: null, replyToId: null } ] } as any);
    fits(out, listMessagesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/channels/10/messages");
    expect(Object.fromEntries(req.query)).toEqual({ limit: "5", after: "9" });
  });
});

describe("discord/edit-message@1", () => {
  const input = { channelId: "10", messageId: "11", content: "Done" };

  test("PATCH /channels/10/messages/11: what it sends and what it answers", async () => {
    const out = await editMessage(input as any, ctx());
    expect(out).toEqual({ messageId: "11" } as any);
    fits(out, editMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PATCH");
    expect(req.path).toBe("/channels/10/messages/11");
    expect(req.body).toEqual({ content: "Done" });
  });
});

describe("discord/delete-message@1", () => {
  const input = { channelId: "10", messageId: "11" };

  test("DELETE /channels/10/messages/11: what it sends and what it answers", async () => {
    const out = await deleteMessage(input as any, ctx());
    expect(out).toEqual({ deleted: true } as any);
    fits(out, deleteMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("DELETE");
    expect(req.path).toBe("/channels/10/messages/11");
  });

  test("an unknown message is gone already; an unknown channel is not_found", async () => {
    fake.script({ path: "/channels/10/messages/11", status: 404, body: { message: "Unknown Message", code: 10008 } });
    expect(await deleteMessage(input, ctx())).toEqual({ deleted: false });
    fake.script({ path: "/channels/10/messages/11", status: 404, body: { message: "Unknown Channel", code: 10003 } });
    expect((await failure(deleteMessage(input, ctx()), deleteMessageContract, conn)).code).toBe("not_found");
  });
});

describe("discord/add-reaction@1", () => {
  const input = { channelId: "10", messageId: "11", emoji: "party:77" };

  test("PUT /channels/10/messages/11/reactions/party%3A77/@me: what it sends and what it answers", async () => {
    const out = await addReaction(input as any, ctx());
    expect(out).toEqual({ added: true } as any);
    fits(out, addReactionContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/channels/10/messages/11/reactions/party%3A77/@me");
  });
});

describe("discord/create-thread@1", () => {
  const input = { channelId: "10", name: "Bug 7", messageId: "11" };

  test("POST /channels/10/messages/11/threads: what it sends and what it answers", async () => {
    const out = await createThread(input as any, ctx());
    expect(out).toEqual({ status: "created", threadId: "11" } as any);
    fits(out, createThreadContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/channels/10/messages/11/threads");
    expect(req.body).toEqual({ name: "Bug 7" });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createThread(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createThreadContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("with no message: a public thread", async () => {
    await createThread({ channelId: "10", name: "Talk" }, ctx());
    expect(fake.requests[0]!.path).toBe("/channels/10/threads");
    expect(fake.requests[0]!.body).toEqual({ name: "Talk", type: 11 });
  });
});

describe("discord/list-channels@1", () => {
  const input = { guildId: "1" };

  test("GET /guilds/1/channels: what it sends and what it answers", async () => {
    const out = await listChannels(input as any, ctx());
    expect(out).toEqual({ channels: [ { id: "3", name: "Work", type: "category", parentId: null, topic: null }, { id: "20", name: "dev", type: "text", parentId: "3", topic: "code" } ] } as any);
    fits(out, listChannelsContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/guilds/1/channels");
  });
});

describe("discord/create-channel@1", () => {
  const input = { guildId: "1", name: "launch", type: "forum" };

  test("POST /guilds/1/channels: what it sends and what it answers", async () => {
    const out = await createChannel(input as any, ctx());
    expect(out).toEqual({ status: "created", channelId: "21" } as any);
    fits(out, createChannelContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/guilds/1/channels");
    expect(req.body).toEqual({ name: "launch", type: 15 });
  });

  test("a step that has started before sends nothing: maybe_created", async () => {
    const out = await createChannel(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_created");
    fits(out, createChannelContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("discord/find-members@1", () => {
  const input = { guildId: "1", query: "ad", limit: 5 };

  test("GET /guilds/1/members/search: what it sends and what it answers", async () => {
    const out = await findMembers(input as any, ctx());
    expect(out).toEqual({ members: [ { userId: "5", username: "ada", name: "Ada L", isBot: false, roleIds: [ "8" ], joinedAt: "2026-12-01T00:00:00Z" } ] } as any);
    fits(out, findMembersContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/guilds/1/members/search");
    expect(Object.fromEntries(req.query)).toEqual({ query: "ad", limit: "5" });
  });
});

describe("discord/list-roles@1", () => {
  const input = { guildId: "1" };

  test("GET /guilds/1/roles: what it sends and what it answers", async () => {
    const out = await listRoles(input as any, ctx());
    expect(out).toEqual({ roles: [ { id: "8", name: "Buyer", managed: false, position: 2 } ] } as any);
    fits(out, listRolesContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/guilds/1/roles");
  });
});

describe("discord/set-role@1", () => {
  const input = { guildId: "1", userId: "5", roleId: "8", has: true, reason: "Bought it" };

  test("PUT /guilds/1/members/5/roles/8: what it sends and what it answers", async () => {
    const out = await setRole(input as any, ctx());
    expect(out).toEqual({ has: true } as any);
    fits(out, setRoleContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/guilds/1/members/5/roles/8");
    expect(req.headers.get("x-audit-log-reason")).toBe("Bought%20it");
  });

  test("has: false takes it away", async () => {
    expect(await setRole({ guildId: "1", userId: "5", roleId: "8", has: false }, ctx())).toEqual({ has: false });
    expect(fake.requests[0]!.method).toBe("DELETE");
  });
});

describe("discord/verify-interaction@1", () => {
  const at = (now = 1770000005000) => ctx({ now, connections: { discord: { publicKey: "ea4a6c63e29c520abef5507b132ec5f9954776aebebe7b92421eea691446d22c" } } });
  const input = {"signature":"42b462723d01e186952390508c4b9d088bc5cdbbf9885a124d1d6fe58b23c817aea303d730f318e660753e9ad40edc00f68c24560873a2ca3d94e51ef9fdc60f","timestamp":"1770000000","body":"{\"type\":2,\"data\":{\"name\":\"deploy\"}}"};

  test("a command, and Discord's own check of the address", async () => {
    expect(await verifyInteraction(input, at())).toEqual({ type: "command", isPing: false, interaction: {"type":2,"data":{"name":"deploy"}} });
    const ping = await verifyInteraction({ signature: "016ce7f893a4b59ce46b4271c466f3063822ff2f774383194344fe5763163cf9ad45e292dd7a33e71396d71ddadcc4091f3b9de73065691d2ce0793f24798c0c", timestamp: "1770000000", body: '{"type":1}' }, at());
    expect([ping.type, ping.isPing]).toEqual(["ping", true]);
  });

  test("another body, a broken signature, an old one: invalid_signature", async () => {
    for (const [over, c] of [[{ body: "{}" }, at()], [{ signature: "zz" }, at()], [{}, at(1770000900000)]] as const)
      expect((await failure(verifyInteraction({ ...input, ...over }, c), verifyInteractionContract, {})).code).toBe("invalid_signature");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [listMessages, { channelId: "10", limit: 5, after: "9" }, listMessagesContract, "/channels/10/messages"],
  [editMessage, { channelId: "10", messageId: "11", content: "Done" }, editMessageContract, "/channels/10/messages/11"],
  [deleteMessage, { channelId: "10", messageId: "11" }, deleteMessageContract, "/channels/10/messages/11"],
  [addReaction, { channelId: "10", messageId: "11", emoji: "party:77" }, addReactionContract, "/channels/10/messages/11/reactions/party%3A77/@me"],
  [createThread, { channelId: "10", name: "Bug 7", messageId: "11" }, createThreadContract, "/channels/10/messages/11/threads"],
  [listChannels, { guildId: "1" }, listChannelsContract, "/guilds/1/channels"],
  [createChannel, { guildId: "1", name: "launch", type: "forum" }, createChannelContract, "/guilds/1/channels"],
  [findMembers, { guildId: "1", query: "ad", limit: 5 }, findMembersContract, "/guilds/1/members/search"],
  [listRoles, { guildId: "1" }, listRolesContract, "/guilds/1/roles"],
  [setRole, { guildId: "1", userId: "5", roleId: "8", has: true, reason: "Bought it" }, setRoleContract, "/guilds/1/members/5/roles/8"],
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
    if (status === 404 && ["discord/delete-message@1"].includes(contract.id)) return; // for these, a missing one is an answer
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
    const e: any = await run(input, ctx({ connections: { discord: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
