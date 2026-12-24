// What an answer to a message needs to go in its thread.
import { gmail, type GmailCtx } from "./gmail.ts";

export type Answer = { threadId: string; to: string; subject: string; inReplyTo: string; references: string };

export async function answerTo(ctx: GmailCtx, messageId: string): Promise<Answer> {
  const wanted = ["From", "Reply-To", "Subject", "Message-ID", "References"].map((h) => `&metadataHeaders=${h}`).join("");
  const m = await gmail(ctx, "GET", `/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}?format=metadata${wanted}`);
  const header = (name: string): string => m.payload?.headers?.find((h: any) => h.name.toLowerCase() === name)?.value.replace(/\s+/g, " ") ?? "";
  const subject = header("subject");
  return {
    threadId: m.threadId, to: header("reply-to") || header("from"), subject: /^re:/i.test(subject) ? subject : `Re: ${subject}`,
    inReplyTo: header("message-id"), references: `${header("references")} ${header("message-id")}`.trim(),
  };
}
