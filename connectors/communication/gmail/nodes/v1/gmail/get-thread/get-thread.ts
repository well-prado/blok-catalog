// gmail/get-thread@1: Reads a whole conversation, each message as plain text, oldest first.
import { gmail, type GmailCtx as Ctx } from "../lib/gmail.ts";

type Input = { threadId: string };
type Output = {
  threadId: string;
  subject: string;
  messages: { id: string; from: string; to: string; date: string; text: string; labelIds: string[]; attachments: { filename: string; attachmentId: string; size: number }[] }[];
};

const text = (data: string) => Buffer.from(data, "base64url").toString("utf8");
const parts = (p: any): any[] => [p, ...(p?.parts ?? []).flatMap(parts)];
function bodyOf(payload: any): string {
  const all = parts(payload).filter((p) => p?.body?.data && !p.filename);
  const plain = all.find((p) => p.mimeType === "text/plain");
  if (plain) return text(plain.body.data);
  const html = all.find((p) => p.mimeType === "text/html");
  return html ? text(html.body.data).replace(/<(style|script)[^]*?<\/\1>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "";
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const got = await gmail(ctx, "GET", `/gmail/v1/users/me/threads/${encodeURIComponent(input.threadId)}?format=full`);
  const header = (m: any, name: string) => m.payload?.headers?.find((h: any) => h.name.toLowerCase() === name)?.value ?? "";
  const messages = (got.messages ?? []).map((m: any) => ({
    id: m.id, from: header(m, "from"), to: header(m, "to"), date: new Date(Number(m.internalDate)).toISOString(), text: bodyOf(m.payload), labelIds: m.labelIds ?? [],
    attachments: parts(m.payload).filter((p) => p?.body?.attachmentId).map((p) => ({ filename: p.filename ?? "", attachmentId: p.body.attachmentId, size: p.body.size ?? 0 })),
  }));
  return { threadId: got.id, subject: got.messages?.[0] ? header(got.messages[0], "subject") : "", messages };
}
