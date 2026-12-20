// gmail/send@1: sends an email (users.messages.send) as an RFC 2822 message, base64url-encoded in `raw`.
// Gmail takes no idempotency key, so a step that has started before (ctx.stepStarts > 1: a crash or timeout after it
// began) sends nothing and answers maybe_sent.
import { fail, gmail, type GmailCtx } from "../lib/gmail.ts";

type Addresses = string | string[];
type Input = {
  to: Addresses;
  subject: string;
  text?: string;
  html?: string;
  cc?: Addresses;
  bcc?: Addresses;
  replyTo?: string;
  from?: string;
};
type Output = { status: "sent" | "maybe_sent"; to: string; messageId?: string; threadId?: string; id: string; provider: "gmail" };

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64").replace(/.{76}(?=.)/g, "$&\r\n"); // RFC 2045 lines
// shortcut: one encoded word for the whole subject (RFC 2047 asks for <= 75 chars each); Gmail reads longer ones.
const word = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);
const part = (type: string, body: string) =>
  `Content-Type: ${type}; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(body)}`;
const list = (a: Addresses | undefined) => (a === undefined ? undefined : Array.isArray(a) ? a.join(", ") : a);

type Head = { to: string; cc?: string; bcc?: string; replyTo?: string; from?: string; subject: string };

function message(h: Head, input: Input): string {
  // shortcut: addresses go out as given, so a display name must be ASCII; encode it as a word if one ever is not.
  const head = [
    h.from && `From: ${h.from}`,
    `To: ${h.to}`,
    h.cc && `Cc: ${h.cc}`,
    h.bcc && `Bcc: ${h.bcc}`, // Gmail reads it for the envelope and strips it from what recipients see
    h.replyTo && `Reply-To: ${h.replyTo}`,
    `Subject: ${word(h.subject)}`,
    "MIME-Version: 1.0",
  ].filter(Boolean);
  if (input.text !== undefined && input.html !== undefined) {
    const boundary = `blok-${crypto.randomUUID()}`;
    return [
      ...head,
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      "",
      `--${boundary}`,
      part("text/plain", input.text),
      `--${boundary}`,
      part("text/html", input.html),
      `--${boundary}--`,
    ].join("\r\n");
  }
  return [...head, input.html !== undefined ? part("text/html", input.html) : part("text/plain", input.text ?? "")].join("\r\n");
}

export default async function execute(input: Input, ctx: GmailCtx): Promise<Output> {
  if (!ctx.connections?.gmail?.accessToken) throw new Error("the gmail connection has no accessToken field");
  const h: Head = {
    to: list(input.to) ?? "",
    cc: list(input.cc),
    bcc: list(input.bcc),
    replyTo: input.replyTo,
    from: input.from,
    subject: input.subject ?? "",
  };
  // A line break in a header would let the caller write headers of its own (a Bcc, another body).
  for (const field of ["to", "cc", "bcc", "replyTo", "from", "subject"] as const)
    if (/[\r\n]/.test(h[field] ?? "")) throw fail("invalid_input", `${field} must be one line`);
  if (!h.to.trim()) throw fail("invalid_input", "to is empty");
  if (input.text === undefined && input.html === undefined) throw fail("invalid_input", "give text, html or both");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", to: h.to, id: "", provider: "gmail" };

  const raw = Buffer.from(message(h, input), "utf8").toString("base64url");
  const got = await gmail(ctx, "POST", "/gmail/v1/users/me/messages/send", { raw }, "; the message may have been sent");
  return { status: "sent", to: h.to, messageId: got?.id, threadId: got?.threadId, id: String(got?.id ?? ""), provider: "gmail" };
}
