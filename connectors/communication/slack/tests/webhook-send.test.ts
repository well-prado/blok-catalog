// slack/webhook-send@1 against the fake incoming webhook: one test per behaviour the contract promises.
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_WEBHOOK_PATH, startFakeSlack } from "../fake/server";
import contract from "../nodes/v1/slack/webhook-send/webhook-send.contract.json";
import execute from "../nodes/v1/slack/webhook-send/webhook-send";

const fake = startFakeSlack();
afterAll(() => fake.stop());
beforeEach(() => fake.reset());

const SECRET = "fakewebhooksecret"; // the part of the webhook URL that must never show

const ctx = (over: Record<string, unknown> = {}) => ({
  runId: "run_1",
  stepKey: "run_1:notify",
  attempt: 1,
  stepStarts: 1,
  connections: { slack: { webhookUrl: fake.webhookUrl } },
  ...over,
});

async function failure(p: Promise<unknown>) {
  const e: any = await p.then(() => null, (e) => e);
  expect(e).toBeInstanceOf(Error);
  expect(contract.errors).toContain(e.code);
  expect(String(e.message)).not.toContain(SECRET);
  return e as Error & { code: string };
}

test("posts the message once to the webhook and answers sent", async () => {
  const blocks = [{ type: "section", text: { type: "mrkdwn", text: "*hi*" } }];
  const out = await execute({ text: "hi", blocks }, ctx());
  expect(out).toEqual({ status: "sent" });
  expect(fake.requests).toHaveLength(1);
  expect(fake.requests[0]).toMatchObject({ method: "POST", path: FAKE_WEBHOOK_PATH, body: { text: "hi", blocks } });
  expect(fake.requests[0]!.headers.get("authorization")).toBeNull();
});

test("a step that started before posts nothing and answers maybe_sent", async () => {
  expect(await execute({ text: "hi" }, ctx({ stepStarts: 2, attempt: 2 }))).toEqual({ status: "maybe_sent" });
  expect(fake.requests).toHaveLength(0);
});

test("no webhookUrl, or one that is not a URL: a configuration error that does not carry it", async () => {
  for (const slack of [{}, { webhookUrl: `not a url ${SECRET}` }]) {
    const e: any = await execute({ text: "hi" }, ctx({ connections: { slack } })).catch((e) => e);
    expect(e).toBeInstanceOf(Error);
    expect(e.code).toBeUndefined();
    expect(String(e.message)).not.toContain(SECRET);
  }
  expect(fake.requests).toHaveLength(0);
});

describe("errors", () => {
  test("a removed or wrong webhook: unauthorized, in Slack's words, without the URL", async () => {
    const wrong = { slack: { webhookUrl: `${fake.url}/services/T0FAKE/B0FAKE/wrong${SECRET}` } };
    const e = await failure(execute({ text: "hi" }, ctx({ connections: wrong })));
    expect(e).toMatchObject({ code: "unauthorized", message: "no_service" });
  });

  test("an archived channel: conflict", async () => {
    fake.script({ path: "/services/*/*/*", status: 410, body: "channel_is_archived" });
    expect((await failure(execute({ text: "hi" }, ctx()))).code).toBe("conflict");
  });

  test("429 with Retry-After: rate_limited, with the wait", async () => {
    fake.limitNext(1);
    const e = await failure(execute({ text: "hi" }, ctx()));
    expect(e.code).toBe("rate_limited");
    expect(e.message).toContain("retry after 1 s");
  });

  test("a 5xx: upstream_unavailable, the message may have been sent", async () => {
    fake.script({ path: FAKE_WEBHOOK_PATH, status: 500 });
    const e = await failure(execute({ text: "hi" }, ctx()));
    expect(e.code).toBe("upstream_unavailable");
    expect(e.message).toContain("may have been sent");
  });

  test("a dropped connection: upstream_unavailable", async () => {
    fake.script({ path: FAKE_WEBHOOK_PATH, drop: true });
    expect((await failure(execute({ text: "hi" }, ctx()))).code).toBe("upstream_unavailable");
  });

  test("nothing listening: upstream_unavailable, without the URL", async () => {
    const down = { slack: { webhookUrl: `http://127.0.0.1:1/services/T0FAKE/B0FAKE/${SECRET}` } };
    expect((await failure(execute({ text: "hi" }, ctx({ connections: down })))).code).toBe("upstream_unavailable");
  });
});
