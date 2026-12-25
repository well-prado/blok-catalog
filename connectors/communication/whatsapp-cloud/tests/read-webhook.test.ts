// whatsapp-cloud/read-webhook@1 on webhooks shaped as Meta's reference shows them, signed here with WebCrypto.
import { expect, test } from "bun:test";
import { FAKE_APP_SECRET, signWebhook } from "../fake/server";
import contract from "../nodes/v1/whatsapp-cloud/read-webhook/read-webhook.contract.json";
import execute from "../nodes/v1/whatsapp-cloud/read-webhook/read-webhook";
import { fitsContract } from "./helpers";

const ctx = { connections: { whatsapp: { appSecret: FAKE_APP_SECRET } } };
const read = async (value: object | null, field = "messages") => {
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: value ? [{ id: "1", changes: [{ field, value }] }] : [] });
  const out = await execute({ body, signature: await signWebhook(body, FAKE_APP_SECRET) }, ctx);
  fitsContract(out, contract);
  return out;
};
const metadata = { display_phone_number: "15550001111", phone_number_id: "100" };
const contacts = [{ profile: { name: "Ana" }, wa_id: "5511999990000" }];
const m = (type: string, inside: object, more: object = {}) => ({ from: "5511999990000", id: `wamid.${type}`, timestamp: "1767225600", type, [type]: inside, ...more });

test("every kind of message, in the order it came", async () => {
  const { messages, statuses } = await read({
    metadata, contacts,
    messages: [
      m("text", { body: "olá ✓" }, { context: { id: "wamid.0" } }),
      m("audio", { id: "77", mime_type: "audio/ogg; codecs=opus", voice: true }),
      m("document", { id: "78", mime_type: "application/pdf", filename: "nota.pdf", caption: "segue" }),
      m("interactive", { type: "button_reply", button_reply: { id: "yes", title: "Sim" } }),
      m("button", { text: "Parar", payload: "stop" }),
      m("location", { latitude: 1, longitude: 2 }),
    ],
  });
  expect(statuses).toEqual([]);
  expect(messages[0]).toMatchObject({ id: "wamid.text", phoneNumberId: "100", from: "5511999990000", name: "Ana", at: "2026-01-01T00:00:00.000Z", type: "text", text: "olá ✓", replyTo: "wamid.0", mediaId: null });
  expect(messages.slice(1).map((x) => [x.type, x.text, x.buttonId, x.mediaId, x.mimeType, x.filename])).toEqual([
    ["audio", null, null, "77", "audio/ogg; codecs=opus", null],
    ["document", "segue", null, "78", "application/pdf", "nota.pdf"],
    ["interactive", "Sim", "yes", null, null, null],
    ["button", "Parar", "stop", null, null, null],
    ["location", null, null, null, null, null],
  ]);
});

test("delivery statuses, with why one failed", async () => {
  const { statuses } = await read({
    metadata,
    statuses: [
      { id: "wamid.A", status: "read", timestamp: "1767225600", recipient_id: "5511999990000" },
      { id: "wamid.B", status: "failed", timestamp: "1767225600", recipient_id: "5511999990000", errors: [{ code: 131047, title: "Re-engagement message", error_data: { details: "More than 24 hours have passed" } }] },
    ],
  });
  expect(statuses).toEqual([
    { messageId: "wamid.A", to: "5511999990000", status: "read", at: "2026-01-01T00:00:00.000Z", error: null },
    { messageId: "wamid.B", to: "5511999990000", status: "failed", at: "2026-01-01T00:00:00.000Z", error: "131047: More than 24 hours have passed" },
  ]);
});

test("a webhook about something else is empty; a changed one is refused", async () => {
  expect(await read({ event: "APPROVED" }, "message_template_status_update")).toEqual({ messages: [], statuses: [] });
  expect(await read(null)).toEqual({ messages: [], statuses: [] });
  const code = (body: string, signature: string) => execute({ body, signature }, ctx).catch((e: any) => e.code);
  expect(await code("{} ", await signWebhook("{}", FAKE_APP_SECRET))).toBe("invalid_signature");
  expect(await code("{}", "sha256=x")).toBe("invalid_signature");
  expect(await code("no", await signWebhook("no", FAKE_APP_SECRET))).toBe("invalid_input");
});
