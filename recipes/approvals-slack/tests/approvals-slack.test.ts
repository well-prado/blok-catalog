// The recipe ejected into a real app with a route that asks, run under blokctl dev --workers against a fake Slack.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { APP_URL, approvalsApp } from "../../../kit/approvals";
import { eventually, hasBlokctl } from "../../../kit/blok-app";
import { startFakeHttp } from "../../../kit/fake-http";

const SECRET = "fake-signing-secret";
const ANA = { id: "ana", name: "Ana", slack: "U1" };

describe.skipIf(!hasBlokctl)("approvals-slack", () => {
  const slack = startFakeHttp((req) =>
    req.body.channel === "UGONE" ? Response.json({ ok: false, error: "channel_not_found" }) : Response.json({ ok: true, channel: `D-${req.body.channel}`, ts: req.body.ts ?? "1700000000.000100" }));
  let it: Awaited<ReturnType<typeof approvalsApp>>;
  beforeAll(async () => {
    it = await approvalsApp("approvals-slack", { slack: { provider: "slack", fields: { botToken: "fake", signingSecret: SECRET, apiBase: slack.url } } });
  }, 120_000);
  afterAll(() => (it?.stop(), slack.stop()));
  beforeEach(() => slack.reset());

  const sent = (to: string) => slack.requests.filter((r) => r.path.endsWith("/chat.postMessage") && r.body.channel === to).map((r) => r.body);
  const updates = () => slack.requests.filter((r) => r.path.endsWith("/chat.update")).map((r) => r.body);
  const post = async (event: object, secret = SECRET) => {
    const body = new URLSearchParams({ payload: JSON.stringify(event) }).toString();
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = `v0=${createHmac("sha256", secret).update(`v0:${timestamp}:${body}`).digest("hex")}`;
    return (await fetch(`${it.app.url}/webhooks/approvals/slack`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", "x-slack-signature": signature, "x-slack-request-timestamp": timestamp }, body })).status;
  };
  // What Slack sends when `user` presses one of the message's buttons
  const press = (message: any, button: number, user = "U1") => {
    const action = message.blocks[1].elements[button];
    return { type: "block_actions", user: { id: user }, channel: { id: "D1" }, message: { ts: "1700000000.000100", blocks: message.blocks }, actions: [{ block_id: message.blocks[1].block_id, action_id: action.action_id, value: action.value }] };
  };
  const asked = async (to: string) => (await eventually(() => sent(to)[0]), sent(to)[0]);

  test("the button approves, wakes the run and leaves the outcome in its place; a second press changes nothing", async () => {
    const { ended } = it.ask({ title: "Refund R$ 900?", details: "Order <42>", approvers: [ANA] });
    const message = await asked("U1");
    expect(message.text).toBe("Refund R$ 900?");
    expect(message.blocks[0].text.text).toMatch(/^rui needs your answer:\nRefund R\$ 900\?\n\nOpen until \d{4}-\d\d-\d\d \d\d:\d\d UTC\.\n\nOrder <42>/);
    expect(message.blocks[1].elements[2].url).toStartWith(`${APP_URL}/approvals/apr_`);
    expect(await post(press(message, 0))).toBe(200);
    expect(await ended()).toMatchObject({ outcome: "approved", approved: true, by: "ana", byName: "Ana", via: "slack" });
    await eventually(() => updates().length === 1);
    expect(updates()[0]).toMatchObject({ channel: "D1", ts: "1700000000.000100", text: "Approved by Ana." });
    expect(updates()[0].blocks.map((b: any) => b.type)).toEqual(["section", "section"]);
    await post(press(message, 1));
    await eventually(() => updates().length === 2);
    expect(it.rows("SELECT status FROM blok_approvals")).toEqual([{ status: "approved" }]);
  }, 60_000);

  test("somebody else, a wrong signature, the link's own press and another app's button change nothing; then a refusal", async () => {
    const { ended } = it.ask({ title: "Second?", approvers: [ANA] });
    const message = await asked("U1");
    expect(await post(press(message, 0), "wrong")).toBe(401);
    expect(await post(press(message, 2))).toBe(200);
    expect(await post({ ...press(message, 0), actions: [{ block_id: "other", action_id: "approve", value: "x" }] })).toBe(200);
    expect(await post(press(message, 0, "U9"))).toBe(200);
    expect((await asked("U9")).text).toBe("You are not one of the people who may answer this.");
    expect(updates()).toEqual([]);
    expect(it.rows("SELECT status FROM blok_approvals WHERE title = 'Second?'")).toEqual([{ status: "open" }]);
    await post(press(message, 1));
    expect(await ended()).toMatchObject({ outcome: "refused", approved: false, by: "ana" });
  }, 60_000);

  // A block older than BLOK beta.44 knows only people: nobody is refused there, the question stays open.
  test("a question to a channel is answered by whoever is in it", async () => {
    const { ended } = it.ask({ title: "Channel?", approvers: [{ id: "refunds", name: "#refunds", slack: "C7" }] });
    const message = await asked("C7");
    await post({ ...press(message, 0, "U9"), channel: { id: "C8" } });
    expect((await asked("U9")).text).toBe("You are not one of the people who may answer this.");
    await post({ ...press(message, 0, "U9"), channel: { id: "C7" } });
    if (!it.takesPlace) return;
    expect(await ended()).toMatchObject({ outcome: "approved", by: "refunds" });
  }, 60_000);

  test("a question that wants a text has only the link; a person Slack does not know is kept in the trail", async () => {
    it.ask({ title: "What now?", kind: "text", approvers: [{ id: "bia", slack: "U2" }, { id: "gone", slack: "UGONE" }] });
    expect((await asked("U2")).blocks[1].elements.map((e: any) => e.action_id)).toEqual(["open"]);
    const trail = () => it.rows("SELECT e.kind, e.who, e.via FROM blok_approval_events e JOIN blok_approvals a ON a.id = e.approval_id WHERE a.title = 'What now?' AND e.kind <> 'asked' ORDER BY e.who");
    await eventually(() => trail().length === 2);
    expect(trail()).toEqual([{ kind: "sent", who: "bia", via: "slack" }, { kind: "send_failed", who: "gone", via: "slack" }]);
  }, 60_000);
});
