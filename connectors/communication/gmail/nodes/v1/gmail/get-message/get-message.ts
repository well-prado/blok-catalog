// gmail/get-message@1: Reads a message: its addresses, subject, text, HTML and what is attached.
import { gmail, type GmailCtx as Ctx } from "../lib/gmail.ts";

type Input = { messageId: string };
type Output = {
  id: string;
  threadId: string;
  from: string;
  to: string;
  cc: string;
  subject: string;
  date: string;
  receivedAt: string;
  text: string;
  html: string;
  snippet: string;
  labelIds: string[];
  attachments: { id: string; filename: string; contentType: string; size: number }[];
};

const header = (m: any, name: string): string =>
  m.payload?.headers?.find((h: any) => h.name.toLowerCase() === name)?.value ?? "";

// Every leaf of the MIME tree, in order.
const leaves = (p: any): any[] => (p?.parts?.length ? p.parts.flatMap(leaves) : p ? [p] : []);

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const m = await gmail(ctx, "GET", `/gmail/v1/users/me/messages/${encodeURIComponent(input.messageId)}?format=full`);
  const parts = leaves(m.payload);
  const body = (type: string) =>
    parts.filter((p) => p.mimeType === type && !p.filename).map((p) => Buffer.from(p.body?.data ?? "", "base64url").toString("utf8")).join("\n");
  const attachments = parts.filter((p) => p.filename && p.body?.attachmentId).map((p) => ({
    id: p.body.attachmentId, filename: p.filename, contentType: p.mimeType ?? "", size: p.body.size ?? 0,
  }));
  return {
    id: m.id, threadId: m.threadId, from: header(m, "from"), to: header(m, "to"), cc: header(m, "cc"), subject: header(m, "subject"),
    date: header(m, "date"), receivedAt: new Date(Number(m.internalDate ?? 0)).toISOString(), text: body("text/plain"), html: body("text/html"),
    snippet: m.snippet ?? "", labelIds: m.labelIds ?? [], attachments,
  };
}
