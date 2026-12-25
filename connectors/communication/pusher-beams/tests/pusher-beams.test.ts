// The pusher-beams nodes against the fake Pusher Beams: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import publish from "../nodes/v1/pusher-beams/publish/publish";
import publishContract from "../nodes/v1/pusher-beams/publish/publish.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = {instanceId: "inst-1", secretKey: "fake-beams-key"};
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { "pusher-beams": { ...conn, apiBase: fake.url } },
  ...over,
});

describe("pusher-beams/publish@1", () => {
  const input = {users: ["user-1"], title: "Hello", body: "Your order shipped"};

  test("POST /publish_api/v1/instances/inst-1/publishes/users: what it sends and what it answers", async () => {
    const out = await publish(input as any, ctx());
    expect(out).toEqual({status: "sent", publishId: "pub-1"} as any);
    fits(out, publishContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/publish_api/v1/instances/inst-1/publishes/users");
    expect(req.body).toEqual({users: ["user-1"], web: {notification: {title: "Hello", body: "Your order shipped"}}, fcm: {notification: {title: "Hello", body: "Your order shipped"}}, apns: {aps: {alert: {title: "Hello", body: "Your order shipped"}}}});
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await publish(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, publishContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test.each([
    ["neither interests nor users", {title: "x"}],
    ["both interests and users", {interests: ["a"], users: ["b"], title: "x"}],
    ["nothing to send", {interests: ["a"]}],
    ["a webhookUrl with users", {users: ["a"], title: "x", webhookUrl: "https://x.test"}],
  ])("%s: invalid_input, nothing sent", async (_, bad) => {
    expect((await failure(publish(bad as any, ctx()), publishContract, conn)).code).toBe("invalid_input");
    expect(fake.requests).toHaveLength(0);
  });

  test("interests, and what a platform's own payload says wins", async () => {
    await publish({ interests: ["orders"], title: "Hi", webhookUrl: "https://x.test/hook", web: { notification: { title: "Web", deep_link: "https://x.test" }, time_to_live: 60 }, apns: { aps: { badge: 3 }, orderId: 1 } }, ctx());
    expect(fake.requests.at(-1)!.path).toBe("/publish_api/v1/instances/inst-1/publishes/interests");
    expect(fake.requests.at(-1)!.body).toEqual({
      interests: ["orders"], webhookUrl: "https://x.test/hook",
      web: { notification: { title: "Web", deep_link: "https://x.test" }, time_to_live: 60 },
      fcm: { notification: { title: "Hi" } },
      apns: { aps: { alert: { title: "Hi" }, badge: 3 }, orderId: 1 },
    });
  });

  test("one platform alone, with no title: only that one", async () => {
    await publish({ interests: ["orders"], fcm: { data: { orderId: "1" } } }, ctx());
    expect(fake.requests.at(-1)!.body).toEqual({ interests: ["orders"], fcm: { data: { orderId: "1" } } });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [publish, {users: ["user-1"], title: "Hello", body: "Your order shipped"}, publishContract, "/publish_api/v1/instances/inst-1/publishes/users"],
];

describe.each(NODES)("failures of %p", (run, input, contract, path) => {
  test.each([
    [400, "invalid_input"],
    [401, "unauthorized"],
    [402, "quota_exceeded"],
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
    const wrong = { "pusher-beams": { ...conn, secretKey: "fake-wrong", apiBase: fake.url } };
    expect((await failure(run(input, ctx({ connections: wrong })), contract, conn)).code).toBe("unauthorized");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { "pusher-beams": {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
