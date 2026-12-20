// msgraph/send-mail@1 (implements email/send@1): POST /users/{from}/sendMail. Graph answers 202 with no body and no
// message id, and takes no idempotency key. So the node's id is its own (ctx.stepKey, else a UUID), carried in the
// message's X-Blok-Message-Id header, and a step that has started before (ctx.stepStarts > 1) sends nothing and
// answers maybe_sent, as telegram does.
import { randomUUID } from "node:crypto";
import { conn, fail, graph, type GraphCtx } from "../lib/client.ts";

type Input = {
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
  subject: string;
  html?: string;
  text?: string;
  replyTo?: string;
  attachments?: { filename: string; contentBase64: string; contentType?: string }[];
  tags?: string[];
  saveToSentItems?: boolean;
};
type Output = { id: string; provider: "msgraph"; status: "sent" | "maybe_sent" };

const MAX_ATTACHED = 4_000_000; // base64 characters in one sendMail: Graph refuses a request over 4 MB

// "Ana <ana@x.com>" or "ana@x.com" to Graph's recipient.
export function recipient(s: string) {
  const m = /^\s*(?:"?([^"<]*?)"?\s*)?<([^<>\s]+@[^<>\s]+)>\s*$/.exec(s);
  const address = (m ? m[2]! : s).trim();
  if (!/^[^@\s<>]+@[^@\s<>]+$/.test(address)) throw fail("invalid_input", `not an email address: ${s}`);
  return { emailAddress: { address, ...(m?.[1] ? { name: m[1].trim() } : {}) } };
}

export default async function execute(input: Input, ctx: GraphCtx): Promise<Output> {
  conn(ctx); // a connection that can give no token is a configuration error, before anything else
  if (input.html === undefined && input.text === undefined) throw fail("invalid_input", "give html, text or both");
  const attached = (input.attachments ?? []).reduce((n, a) => n + a.contentBase64.length, 0);
  if (attached > MAX_ATTACHED) throw fail("invalid_input", `attachments total ${attached} base64 characters; Graph's sendMail takes ${MAX_ATTACHED}`);
  const sender = recipient(input.from);
  const message = {
    subject: input.subject,
    body: input.html !== undefined ? { contentType: "HTML", content: input.html } : { contentType: "Text", content: input.text },
    toRecipients: input.to.map(recipient),
    ...(input.cc?.length ? { ccRecipients: input.cc.map(recipient) } : {}),
    ...(input.bcc?.length ? { bccRecipients: input.bcc.map(recipient) } : {}),
    ...(input.replyTo ? { replyTo: [recipient(input.replyTo)] } : {}),
    ...(input.tags?.length ? { categories: input.tags } : {}),
    ...(input.attachments?.length
      ? {
          attachments: input.attachments.map((a) => ({
            "@odata.type": "#microsoft.graph.fileAttachment",
            name: a.filename,
            contentType: a.contentType ?? "application/octet-stream",
            contentBytes: a.contentBase64,
          })),
        }
      : {}),
  };
  const id = ctx.stepKey ?? randomUUID();
  if ((ctx.stepStarts ?? 1) > 1) return { id, provider: "msgraph", status: "maybe_sent" };

  await graph(ctx, "POST", `/v1.0/users/${encodeURIComponent(sender.emailAddress.address)}/sendMail`, {
    body: {
      message: { ...message, internetMessageHeaders: [{ name: "X-Blok-Message-Id", value: id }] },
      saveToSentItems: input.saveToSentItems ?? true,
    },
    maybe: "; the email may have been sent",
  });
  return { id, provider: "msgraph", status: "sent" };
}
