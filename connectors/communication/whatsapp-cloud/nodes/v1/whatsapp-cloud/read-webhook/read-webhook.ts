// whatsapp-cloud/read-webhook@1: checks a webhook's X-Hub-Signature-256 (HMAC-SHA256 of the raw body, keyed by the app
// secret) in constant time, and answers its messages and statuses as flat lists.
import { createHmac, timingSafeEqual } from "node:crypto";

type Input = { body: string; signature: string };
type Ctx = { connections?: { whatsapp?: { appSecret?: string } } };
type Message = {
  id: string; phoneNumberId: string; from: string; name: string | null; at: string; type: string; text: string | null; buttonId: string | null;
  mediaId: string | null; mimeType: string | null; filename: string | null; replyTo: string | null; message: unknown;
};
type Status = { messageId: string; to: string | null; status: string; at: string; error: string | null };
type Output = { messages: Message[]; statuses: Status[] };

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });
const iso = (seconds: unknown) => new Date(Number(seconds) * 1000).toISOString();

function messageOf(m: any, value: any): Message {
  const from = String(m.from ?? m.from_user_id ?? "");
  const contacts: any[] = value.contacts ?? [];
  const contact = contacts.find((c) => c.wa_id === from || c.user_id === from) ?? (contacts.length === 1 ? contacts[0] : undefined);
  const inside = m[m.type] ?? {};
  const picked = m.interactive?.button_reply ?? m.interactive?.list_reply;
  return {
    id: String(m.id), phoneNumberId: String(value.metadata?.phone_number_id ?? ""), from, name: contact?.profile?.name ?? null, at: iso(m.timestamp), type: String(m.type),
    text: m.text?.body ?? picked?.title ?? m.button?.text ?? inside.caption ?? null,
    buttonId: picked?.id ?? m.button?.payload ?? null,
    mediaId: inside.id && inside.mime_type ? String(inside.id) : null,
    mimeType: inside.mime_type ?? null, filename: inside.filename ?? null, replyTo: m.context?.id ?? null, message: m,
  };
}

const statusOf = (s: any): Status => ({
  messageId: String(s.id), to: s.recipient_id ?? null, status: String(s.status), at: iso(s.timestamp),
  error: s.errors?.[0] ? `${s.errors[0].code}: ${s.errors[0].error_data?.details ?? s.errors[0].title}` : null,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const appSecret = ctx.connections?.whatsapp?.appSecret;
  if (!appSecret) throw new Error("the whatsapp connection has no appSecret field");
  const given = /^sha256=([0-9a-f]{64})$/i.exec(input.signature.trim())?.[1];
  const expected = createHmac("sha256", appSecret).update(input.body, "utf8").digest();
  if (!given || !timingSafeEqual(Buffer.from(given, "hex"), expected)) throw fail("invalid_signature", "the X-Hub-Signature-256 does not match this body");
  let event: any;
  try {
    event = JSON.parse(input.body);
  } catch {
    throw fail("invalid_input", "the body is not JSON");
  }
  const values: any[] = (event?.entry ?? []).flatMap((e: any) => e.changes ?? []).filter((c: any) => c.field === "messages").map((c: any) => c.value ?? {});
  return {
    messages: values.flatMap((v) => (v.messages ?? []).map((m: any) => messageOf(m, v))),
    statuses: values.flatMap((v) => (v.statuses ?? []).map(statusOf)),
  };
}
