// gmail/reply@1: Answers a message in its thread, to whoever it says to answer.
// Gmail takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { gmail, type GmailCtx as Ctx } from "../lib/gmail.ts";
import { mail } from "../lib/mime.ts";

type Input = { messageId: string; text?: string; html?: string; to?: string; cc?: string; from?: string };
type Output = { status: "sent" | "maybe_sent"; messageId?: string; threadId?: string; to?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const wanted = ["From", "Reply-To", "Subject", "Message-ID", "References"].map((h) => `&metadataHeaders=${h}`).join("");
  const m = await gmail(ctx, "GET", `/gmail/v1/users/me/messages/${encodeURIComponent(input.messageId)}?format=metadata${wanted}`);
  const header = (name: string): string => m.payload?.headers?.find((h: any) => h.name.toLowerCase() === name)?.value.replace(/\s+/g, " ") ?? "";
  const subject = header("subject");
  const { to, raw } = mail({
    to: input.to ?? (header("reply-to") || header("from")), cc: input.cc, from: input.from, text: input.text, html: input.html,
    subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`,
    inReplyTo: header("message-id"), references: `${header("references")} ${header("message-id")}`.trim(),
  });
  const got = await gmail(ctx, "POST", "/gmail/v1/users/me/messages/send", { raw, threadId: m.threadId }, "; the message may have been sent");
  return { status: "sent", messageId: got.id, threadId: got.threadId, to };
}
