// The pushpad nodes against the fake Pushpad: the request each one sends, what it answers, and each declared failure.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { refusal, startFake } from "../fake/server";
import sendNotification from "../nodes/v1/pushpad/send-notification/send-notification";
import sendNotificationContract from "../nodes/v1/pushpad/send-notification/send-notification.contract.json";
import { failure, fits } from "./contract";

const fake = startFake();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const conn = {accessToken: "fake-pushpad-token", projectId: "42"};
const ctx = (over: Record<string, unknown> = {}): any => ({
  stepKey: "run_1:step",
  attempt: 1,
  stepStarts: 1,
  connections: { pushpad: { ...conn, apiBase: fake.url } },
  ...over,
});

describe("pushpad/send-notification@1", () => {
  const input = {body: "Your order shipped", targetUrl: "https://example.com/orders/42", uids: ["user-1"]};

  test("POST /api/v1/projects/42/notifications: what it sends and what it answers", async () => {
    const out = await sendNotification(input as any, ctx());
    expect(out).toEqual({status: "sent", id: 197123, scheduled: 2, uids: ["user-1"]} as any);
    fits(out, sendNotificationContract.output);
    const req = fake.requests.at(-1)!;
    expect(req.method).toBe("POST");
    expect(req.path).toBe("/api/v1/projects/42/notifications");
    expect(req.body).toEqual({notification: {body: "Your order shipped", target_url: "https://example.com/orders/42"}, uids: ["user-1"]});
  });

  test("a step that has started before sends nothing: maybe_sent", async () => {
    const out = await sendNotification(input as any, ctx({ stepStarts: 2 }));
    expect(out.status).toBe("maybe_sent");
    fits(out, sendNotificationContract.output);
    expect(fake.requests).toHaveLength(0);
  });

  test("every option goes under Pushpad's name for it", async () => {
    await sendNotification({
      body: "Sale", title: "Shop", iconUrl: "https://x.test/i.png", badgeUrl: "https://x.test/b.png", imageUrl: "https://x.test/m.png", ttlSeconds: 60,
      requireInteraction: true, silent: false, urgent: true, starred: true, customData: "42", sendAt: "2027-01-01T09:00:00Z", customMetrics: ["promo"],
      actions: [{ title: "Buy", targetUrl: "https://x.test/buy", icon: "https://x.test/a.png", action: "buy" }], tags: ["vip && !muted"],
    }, ctx());
    expect(fake.requests.at(-1)!.body).toEqual({
      notification: {
        body: "Sale", title: "Shop", icon_url: "https://x.test/i.png", badge_url: "https://x.test/b.png", image_url: "https://x.test/m.png", ttl: 60,
        require_interaction: true, silent: false, urgent: true, starred: true, custom_data: "42", send_at: "2027-01-01T09:00:00Z", custom_metrics: ["promo"],
        actions: [{ title: "Buy", target_url: "https://x.test/buy", icon: "https://x.test/a.png", action: "buy" }],
      },
      tags: ["vip && !muted"],
    });
  });
});

// [node, input, contract, the call that fails]
const NODES: [(input: any, ctx: any) => Promise<unknown>, unknown, { id: string; errors: string[] }, string][] = [
  [sendNotification, {body: "Your order shipped", targetUrl: "https://example.com/orders/42", uids: ["user-1"]}, sendNotificationContract, "/api/v1/projects/42/notifications"],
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
    const wrong = { pushpad: { ...conn, accessToken: "fake-wrong", apiBase: fake.url } };
    expect((await failure(run(input, ctx({ connections: wrong })), contract, conn)).code).toBe("unauthorized");
  });

  test("an empty connection: a configuration error, nothing sent", async () => {
    const e: any = await run(input, ctx({ connections: { pushpad: {} } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(fake.requests).toHaveLength(0);
  });
});
