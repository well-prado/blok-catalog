// msgraph/get-message@1: Reads a message with its body and, up to 5 MB in all, its attached files.
import { graph, mailbox, fail, type GraphCtx as Ctx } from "../lib/client.ts";

type Input = { user?: string; messageId: string; asText?: boolean; withFiles?: boolean };
type Output = {
  id: string;
  subject: string;
  from: string;
  to: string[];
  cc: string[];
  receivedAt: string;
  body: string;
  bodyType: "html" | "text";
  attachments: { id: string; filename: string; contentType: string; size: number; contentBase64?: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = `${mailbox(ctx, input.user)}/messages/${encodeURIComponent(input.messageId)}`;
  const { body: m } = await graph(ctx, "GET", path, { headers: input.asText ? { prefer: 'outlook.body-content-type="text"' } : {} });
  const listed = m.hasAttachments ? (await graph(ctx, "GET", `${path}/attachments?$select=id,name,contentType,size`)).body.value : [];
  const total = listed.reduce((sum: number, f: any) => sum + (f.size ?? 0), 0);
  if (input.withFiles && total > 5_242_880) throw fail("provider_rejected", `the files have ${total} bytes; this node answers up to 5 MB`);
  const attachments: Output["attachments"] = [];
  for (const f of listed) {
    const got = input.withFiles ? (await graph(ctx, "GET", `${path}/attachments/${encodeURIComponent(f.id)}`)).body : {};
    const content = got.contentBytes === undefined ? {} : { contentBase64: got.contentBytes };
    attachments.push({ id: f.id, filename: f.name ?? "", contentType: f.contentType ?? "", size: f.size ?? 0, ...content });
  }
  const addresses = (list: any[] = []) => list.map((r) => r.emailAddress?.address ?? "");
  return {
    id: m.id, subject: m.subject ?? "", from: m.from?.emailAddress?.address ?? "", to: addresses(m.toRecipients), cc: addresses(m.ccRecipients),
    receivedAt: m.receivedDateTime, body: m.body?.content ?? "", bodyType: m.body?.contentType === "text" ? "text" : "html", attachments,
  };
}
