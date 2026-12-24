// An email as the RFC 2822 message Gmail takes in `raw`, base64url-encoded.
import { fail } from "./gmail.ts";

export type Addresses = string | string[];
export type Attachment = { filename: string; contentBase64: string; contentType?: string };
export type Mail = {
  to: Addresses;
  subject: string;
  text?: string;
  html?: string;
  cc?: Addresses;
  bcc?: Addresses;
  replyTo?: string;
  from?: string;
  attachments?: Attachment[];
  inReplyTo?: string; // the Message-ID this one answers
  references?: string;
};

const lines = (b64: string) => b64.replace(/.{76}(?=.)/g, "$&\r\n"); // RFC 2045 lines
const b64 = (s: string) => lines(Buffer.from(s, "utf8").toString("base64"));
// shortcut: one encoded word for the whole subject (RFC 2047 asks for <= 75 chars each); Gmail reads longer ones.
const word = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`);
const part = (type: string, body: string) =>
  `Content-Type: ${type}; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${b64(body)}`;
const list = (a: Addresses | undefined) => (a === undefined ? undefined : Array.isArray(a) ? a.join(", ") : a);

function multipart(kind: string, parts: string[]): string {
  const boundary = `blok-${crypto.randomUUID()}`;
  return [`Content-Type: multipart/${kind}; boundary="${boundary}"`, "", ...parts.flatMap((p) => [`--${boundary}`, p]), `--${boundary}--`].join("\r\n");
}

function attached(a: Attachment): string {
  const type = a.contentType ?? "application/octet-stream";
  if (/[\r\n"]/.test(a.filename + type)) throw fail("invalid_input", "an attachment's filename and contentType take no quote or line break");
  const name = /^[\x20-\x7e]*$/.test(a.filename) ? `filename="${a.filename}"` : `filename*=UTF-8''${encodeURIComponent(a.filename)}`;
  const bytes = Buffer.from(a.contentBase64, "base64").toString("base64");
  return `Content-Type: ${type}\r\nContent-Disposition: attachment; ${name}\r\nContent-Transfer-Encoding: base64\r\n\r\n${lines(bytes)}`;
}

// The message and its recipients as one line. Refuses (invalid_input) what must not go out.
export function mail(input: Mail): { to: string; raw: string } {
  const h = {
    to: list(input.to) ?? "", cc: list(input.cc), bcc: list(input.bcc), replyTo: input.replyTo, from: input.from,
    subject: input.subject ?? "", inReplyTo: input.inReplyTo, references: input.references,
  };
  // A line break in a header would let the caller write headers of its own (a Bcc, another body).
  for (const [field, value] of Object.entries(h)) if (/[\r\n]/.test(value ?? "")) throw fail("invalid_input", `${field} must be one line`);
  if (!h.to.trim()) throw fail("invalid_input", "to is empty");
  if (input.text === undefined && input.html === undefined) throw fail("invalid_input", "give text, html or both");
  // shortcut: addresses go out as given, so a display name must be ASCII; encode it as a word if one ever is not.
  const head = [
    h.from && `From: ${h.from}`,
    `To: ${h.to}`,
    h.cc && `Cc: ${h.cc}`,
    h.bcc && `Bcc: ${h.bcc}`, // Gmail reads it for the envelope and strips it from what recipients see
    h.replyTo && `Reply-To: ${h.replyTo}`,
    `Subject: ${word(h.subject)}`,
    h.inReplyTo && `In-Reply-To: ${h.inReplyTo}`,
    h.references && `References: ${h.references}`,
    "MIME-Version: 1.0",
  ].filter(Boolean);
  const texts = [
    ...(input.text === undefined ? [] : [part("text/plain", input.text)]),
    ...(input.html === undefined ? [] : [part("text/html", input.html)]),
  ];
  const body = texts.length > 1 ? multipart("alternative", texts) : texts[0]!;
  const whole = input.attachments?.length ? multipart("mixed", [body, ...input.attachments.map(attached)]) : body;
  return { to: h.to, raw: Buffer.from([...head, whole].join("\r\n"), "utf8").toString("base64url") };
}
