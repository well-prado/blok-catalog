// The recipe ejected into a real app with a route that asks, run under blokctl dev --workers against a fake Telegram.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { APP_URL, approvalsApp } from "../../../kit/approvals";
import { eventually, hasBlokctl } from "../../../kit/blok-app";
import { startFakeHttp } from "../../../kit/fake-http";

const SECRET = "fake-webhook-secret";
const ANA = { id: "ana", name: "Ana", telegram: "10" };

describe.skipIf(!hasBlokctl)("approvals-telegram", () => {
  const telegram = startFakeHttp((req) => {
    if (req.path.endsWith("/answerCallbackQuery")) return Response.json({ ok: true, result: true });
    if (req.body.chat_id === "99") return Response.json({ ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" }, { status: 403 });
    return Response.json({ ok: true, result: { message_id: 7, date: 1_700_000_000, chat: { id: 10, type: "private" } } });
  });
  let it: Awaited<ReturnType<typeof approvalsApp>>;
  beforeAll(async () => {
    it = await approvalsApp("approvals-telegram", { telegram: { provider: "telegram", fields: { token: "1:fake", webhookSecret: SECRET, apiBase: telegram.url } } });
  }, 120_000);
  afterAll(() => (it?.stop(), telegram.stop()));
  beforeEach(() => telegram.reset());

  const calls = (method: string) => telegram.requests.filter((r) => r.path.endsWith(`/${method}`)).map((r) => r.body);
  const asked = async (to: string) => (await eventually(() => calls("sendMessage").find((m) => m.chat_id === to)))!;
  let updates = 0;
  // What Telegram sends when `user` presses a button with this data
  const press = (message: any, data: string, user = 10) => ({ update_id: ++updates, callback_query: { id: `q${updates}`, from: { id: user }, message: { message_id: 7, date: 1, chat: { id: 10, type: "private" }, text: message.text }, data } });
  const post = async (body: object, secret = SECRET) =>
    (await fetch(`${it.app.url}/webhooks/approvals/telegram`, { method: "POST", headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": secret }, body: JSON.stringify(body) })).status;
  const buttons = (message: any) => message.reply_markup.inline_keyboard;

  test("the button approves, wakes the run and leaves the outcome in its place; an update sent twice counts once", async () => {
    const { ended } = it.ask({ title: "Refund R$ 900?", details: "Order <42>", approvers: [ANA] });
    const message = await asked("10");
    expect(message.text).toMatch(/^rui needs your answer:\nRefund R\$ 900\?\n\nOpen until .* UTC\.\n\nOrder <42>/);
    expect(buttons(message)[1][0].url).toStartWith(`${APP_URL}/approvals/apr_`);
    const update = press(message, buttons(message)[0][0].callback_data);
    expect(await post(update)).toBe(200);
    expect(await ended()).toMatchObject({ outcome: "approved", approved: true, by: "ana", via: "telegram" });
    expect(await post(update)).toBe(200);
    await eventually(() => calls("answerCallbackQuery").length === 1);
    expect(calls("answerCallbackQuery")[0]).toMatchObject({ callback_query_id: update.callback_query.id, text: "Approved by Ana." });
    expect(calls("editMessageText")[0]).toMatchObject({ chat_id: "10", message_id: 7, text: `${message.text.trim()}\n\nApproved by Ana.` });
    await Bun.sleep(1_000);
    expect(calls("answerCallbackQuery")).toHaveLength(1);
  }, 60_000);

  test("somebody else, a wrong secret, a message and another button change nothing; then a refusal", async () => {
    const { ended } = it.ask({ title: "Second?", approvers: [ANA] });
    const message = await asked("10");
    const [approve, refuse] = buttons(message)[0].map((b: any) => b.callback_data);
    expect(await post(press(message, approve), "wrong")).toBe(401);
    expect(await post({ update_id: ++updates, message: { message_id: 8, date: 1, chat: { id: 10, type: "private" }, text: "oi" } })).toBe(200);
    expect(await post(press(message, "menu"))).toBe(200);
    expect(await post(press(message, "42"))).toBe(200);
    expect(await post(press(message, approve, 55))).toBe(200);
    await eventually(() => calls("answerCallbackQuery").length === 1);
    expect(calls("answerCallbackQuery")[0].text).toBe("You are not one of the people who may answer this.");
    expect(calls("editMessageText")).toEqual([]);
    expect(it.rows("SELECT status FROM blok_approvals WHERE title = 'Second?'")).toEqual([{ status: "open" }]);
    await post(press(message, refuse));
    expect(await ended()).toMatchObject({ outcome: "refused", approved: false, by: "ana" });
  }, 60_000);

  test("a question that wants a text has only the link; a person who blocked the bot is kept in the trail", async () => {
    it.ask({ title: "What now?", kind: "text", approvers: [{ id: "bia", telegram: "20" }, { id: "gone", telegram: "99" }] });
    expect(buttons(await asked("20")).flat().map((b: any) => b.text)).toEqual(["Open and answer"]);
    const trail = () => it.rows("SELECT e.kind, e.who, e.via FROM blok_approval_events e JOIN blok_approvals a ON a.id = e.approval_id WHERE a.title = 'What now?' AND e.kind <> 'asked' ORDER BY e.who");
    await eventually(() => trail().length === 2);
    expect(trail()).toEqual([{ kind: "sent", who: "bia", via: "telegram" }, { kind: "send_failed", who: "gone", via: "telegram" }]);
  }, 60_000);
});
