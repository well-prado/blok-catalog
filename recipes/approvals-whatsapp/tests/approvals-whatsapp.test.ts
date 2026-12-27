// The recipe ejected into a real app with a route that asks, run under blokctl dev --workers against a fake WhatsApp.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { FAKE_APP_SECRET, signWebhook } from "../../../connectors/communication/whatsapp-cloud/fake/server";
import { approvalsApp } from "../../../kit/approvals";
import { eventually, hasBlokctl } from "../../../kit/blok-app";
import { startFakeHttp } from "../../../kit/fake-http";

const ANA = { id: "ana", name: "Ana", whatsapp: "+55 11 98765-4321" };
const ANA_FROM = "551187654321"; // how WhatsApp still names many Brazilian mobiles: without the 9

describe.skipIf(!hasBlokctl)("approvals-whatsapp", () => {
  const meta = startFakeHttp((req) =>
    req.body.to === "+1 000"
      ? Response.json({ error: { message: "Recipient phone number not in allowed list", type: "OAuthException", code: 131030 } }, { status: 400 })
      : Response.json({ messaging_product: "whatsapp", contacts: [{ input: req.body.to, wa_id: ANA_FROM }], messages: [{ id: "wamid.OUT" }] }));
  let it: Awaited<ReturnType<typeof approvalsApp>>;
  beforeAll(async () => {
    it = await approvalsApp(
      "approvals-whatsapp",
      { whatsapp: { provider: "whatsapp-cloud", fields: { accessToken: "fake", phoneNumberId: "100", appSecret: FAKE_APP_SECRET, verifyToken: "minhas palavras", apiBase: `${meta.url}/v27.0` } } },
      { BLOK_PUBLIC_WHATSAPP_LANGUAGE: "pt_BR" },
    );
  }, 120_000);
  afterAll(() => (it?.stop(), meta.stop()));
  beforeEach(() => meta.reset());

  const sent = (type: string) => meta.requests.filter((r) => r.body?.type === type).map((r) => r.body);
  const asked = async (to: string) => (await eventually(() => sent("template").find((m) => m.to === to)))!.template;
  const texts = () => sent("text").map((m) => [m.to, m.text.body]);
  const payload = (template: any, button: number) => template.components.filter((c: any) => c.type === "button")[button].parameters[0].payload;
  let ids = 0;
  const hook = (from: string, type: string, inside: object) => ({
    object: "whatsapp_business_account",
    entry: [{ id: "1", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: "100" }, messages: [{ from, id: `wamid.IN${++ids}`, timestamp: "1767225600", type, [type]: inside }] } }] }],
  });
  const press = (from: string, data: string) => hook(from, "button", { payload: data, text: "Aprovar" });
  const post = async (event: object, secret = FAKE_APP_SECRET) => {
    const body = JSON.stringify(event);
    return (await fetch(`${it.app.url}/webhooks/approvals/whatsapp`, { method: "POST", headers: { "content-type": "application/json", "x-hub-signature-256": await signWebhook(body, secret) }, body })).status;
  };

  test("the template's button approves and wakes the run; an event sent twice is answered once", async () => {
    const { ended } = it.ask({ title: "Refund\n  R$ 900?", approvers: [ANA] });
    const template = await asked(ANA.whatsapp);
    expect(template).toMatchObject({ name: "approval_buttons", language: { code: "pt_BR" } });
    // Meta refuses a line break in a parameter
    expect(template.components[0].parameters.map((p: any) => p.text)).toEqual(["Ana", "Refund R$ 900?", expect.stringMatching(/ UTC$/)]);
    expect(template.components[3].parameters[0].text).toMatch(/^apr_[0-9a-f]{24}\?token=[\w-]{32}$/);
    const event = press(ANA_FROM, payload(template, 0));
    expect(await post(event)).toBe(200);
    expect(await ended()).toMatchObject({ outcome: "approved", approved: true, by: "ana", via: "whatsapp" });
    expect(await post(event)).toBe(200);
    await eventually(() => texts().length === 1);
    await Bun.sleep(1_000);
    expect(texts()).toEqual([[ANA_FROM, "Approved by Ana."]]);
  }, 60_000);

  test("somebody else, a wrong signature, a text and another button change nothing; then a refusal", async () => {
    const { ended } = it.ask({ title: "Second?", approvers: [ANA] });
    const template = await asked(ANA.whatsapp);
    expect(await post(press(ANA_FROM, payload(template, 0)), "wrong")).toBe(401);
    expect(await post(hook(ANA_FROM, "text", { body: "sim" }))).toBe(200);
    expect(await post(press(ANA_FROM, "menu"))).toBe(200);
    expect(await post(press("15550001111", payload(template, 0)))).toBe(200);
    await eventually(() => texts().length === 1);
    expect(texts()).toEqual([["15550001111", "You are not one of the people who may answer this."]]);
    expect(it.rows("SELECT status FROM blok_approvals WHERE title = 'Second?'")).toEqual([{ status: "open" }]);
    await post(press(ANA_FROM, payload(template, 1)));
    expect(await ended()).toMatchObject({ outcome: "refused", approved: false, by: "ana" });
  }, 60_000);

  test("a question that wants a text has only the link; a number WhatsApp refuses is kept in the trail", async () => {
    it.ask({ title: "What now?", kind: "text", approvers: [{ id: "bia", whatsapp: "+15550002222" }, { id: "gone", whatsapp: "+1 000" }] });
    const template = await asked("+15550002222");
    expect(template.name).toBe("approval_link");
    expect(template.components.map((c: any) => c.sub_type ?? c.type)).toEqual(["body", "url"]);
    const trail = () => it.rows("SELECT e.kind, e.who, e.via FROM blok_approval_events e JOIN blok_approvals a ON a.id = e.approval_id WHERE a.title = 'What now?' AND e.kind <> 'asked' ORDER BY e.who");
    await eventually(() => trail().length === 2);
    expect(trail()).toEqual([{ kind: "sent", who: "bia", via: "whatsapp" }, { kind: "send_failed", who: "gone", via: "whatsapp" }]);
  }, 60_000);

  test("Meta's check of the address", async () => {
    const check = (token: string) => fetch(`${it.app.url}/webhooks/approvals/whatsapp?hub.mode=subscribe&hub.challenge=123&hub.verify_token=${encodeURIComponent(token)}`);
    const right = await check("minhas palavras");
    expect([right.status, await right.text()]).toEqual([200, "123"]);
    expect((await check("other")).status).toBe(403);
  });
});
