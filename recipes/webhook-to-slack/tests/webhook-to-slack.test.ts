// The recipe ejected into a real app with the slack connector, run under blokctl dev against the fake Slack.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { FAKE_BOT_TOKEN, startFakeSlack } from "../../../connectors/communication/slack/fake/server";
import { eventually, hasBlokctl, recipeApp, type RecipeApp } from "../../../kit/blok-app";

const SECRET = "test-webhook-secret";
const CHANNEL = "C0ALERTS";

describe.skipIf(!hasBlokctl)("webhook-to-slack", () => {
  const slack = startFakeSlack();
  let app: RecipeApp;
  beforeAll(async () => {
    app = await recipeApp("webhook-to-slack", {
      connections: { slack: { provider: "slack", fields: { botToken: FAKE_BOT_TOKEN, apiBase: slack.url } } },
      env: { INBOUND_WEBHOOK_SECRET: SECRET, BLOK_PUBLIC_SLACK_CHANNEL: CHANNEL },
      workers: true,
    });
  }, 60_000);
  afterAll(() => {
    app?.stop();
    slack.stop();
  });

  const send = (event: unknown, secret = SECRET) => {
    const body = JSON.stringify(event);
    const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;
    return fetch(`${app.url}/webhooks/inbound`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-signature": signature },
      body,
    });
  };
  const posted = (text: string) => slack.requestsTo("/chat.postMessage").filter((r) => r.body?.text === text);

  test("a signed event is answered 202 and posted to the channel", async () => {
    const res = await send({ id: "evt_1", text: "deploy finished" });
    expect(res.status).toBe(202);
    const [post] = await eventually(() => posted("deploy finished").length && posted("deploy finished"));
    expect(post.body.channel).toBe(CHANNEL);
  }, 15_000);

  test("the same event sent twice is posted once", async () => {
    expect((await send({ id: "evt_2", text: "only once" })).status).toBe(202);
    // A repeated signed delivery is answered by the host itself (200 {"status": "duplicate"}) since BLOK's webhook_once.
    expect((await send({ id: "evt_2", text: "only once" })).status).toBe(200);
    await eventually(() => posted("only once").length);
    await Bun.sleep(1500);
    expect(posted("only once").length).toBe(1);
  }, 15_000);

  test("an event signed with another secret is refused and never posted", async () => {
    expect((await send({ id: "evt_3", text: "forged" }, "not-the-secret")).status).toBe(401);
    await Bun.sleep(500);
    expect(posted("forged").length).toBe(0);
  });

  test("while Slack is down the post is retried until it goes through", async () => {
    slack.script({ path: "/chat.postMessage", status: 503 });
    expect((await send({ id: "evt_4", text: "after an outage" })).status).toBe(202);
    await eventually(() => posted("after an outage").length, 30_000);
    expect(slack.requestsTo("/chat.postMessage").length).toBeGreaterThanOrEqual(3);
  }, 40_000);
});
