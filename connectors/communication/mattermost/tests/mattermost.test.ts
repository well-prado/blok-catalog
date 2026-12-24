// The mattermost nodes against the fake Mattermost: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import postMessage from "../nodes/v1/mattermost/post-message/post-message";
import postMessageContract from "../nodes/v1/mattermost/post-message/post-message.contract.json";
import updateMessage from "../nodes/v1/mattermost/update-message/update-message";
import updateMessageContract from "../nodes/v1/mattermost/update-message/update-message.contract.json";
import findChannel from "../nodes/v1/mattermost/find-channel/find-channel";
import findChannelContract from "../nodes/v1/mattermost/find-channel/find-channel.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = { token: "fake-mattermost-token" };
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { mattermost: { ...conn, serverUrl: fake.url } },
  ...over,
});

describe("mattermost/post-message@1", () => {
  const input = { channelId: "ch1", text: "Deploy **done**", threadId: "p0" };

  test("POST /api/v4/posts: what it sends and what it answers", async () => {
    const out = await postMessage(input as any, ctx());
    expect(out).toEqual({ status: "sent", id: "p1" } as any);
    fits(out, postMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v4/posts");
    expect(req.body).toEqual({ channel_id: "ch1", message: "Deploy **done**", root_id: "p0" });
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await postMessage(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, postMessageContract.output);
    expect(fake.requests).toHaveLength(0);
  });
});

describe("mattermost/update-message@1", () => {
  const input = { messageId: "p1", text: "Done" };

  test("PUT /api/v4/posts/p1/patch: what it sends and what it answers", async () => {
    const out = await updateMessage(input as any, ctx());
    expect(out).toEqual({ id: "p1" } as any);
    fits(out, updateMessageContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("PUT");
    expect(req.path).toBe("/api/v4/posts/p1/patch");
    expect(req.body).toEqual({ message: "Done" });
  });
});

describe("mattermost/find-channel@1", () => {
  const input = { team: "acme", channel: "deploys" };

  test("GET /api/v4/teams/name/acme/channels/name/deploys: what it sends and what it answers", async () => {
    const out = await findChannel(input as any, ctx());
    expect(out).toEqual({ id: "ch1", displayName: "Deploys" } as any);
    fits(out, findChannelContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("GET");
    expect(req.path).toBe("/api/v4/teams/name/acme/channels/name/deploys");
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [postMessage, { channelId: "ch1", text: "Deploy **done**", threadId: "p0" }, postMessageContract, "/api/v4/posts"],
  [updateMessage, { messageId: "p1", text: "Done" }, updateMessageContract, "/api/v4/posts/p1/patch"],
  [findChannel, { team: "acme", channel: "deploys" }, findChannelContract, "/api/v4/teams/name/acme/channels/name/deploys"],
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

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path, drop: true, times: 3 });
    expect((await failure(run(input, ctx()), contract, conn)).code).toBe("upstream_unavailable");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { mattermost: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
