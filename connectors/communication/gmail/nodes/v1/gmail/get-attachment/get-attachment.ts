// gmail/get-attachment@1: Downloads an attachment of up to 5 MB.
import { gmail, fail, type GmailCtx as Ctx } from "../lib/gmail.ts";

type Input = { messageId: string; attachmentId: string };
type Output = { contentBase64: string; size: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = `/gmail/v1/users/me/messages/${encodeURIComponent(input.messageId)}/attachments/${encodeURIComponent(input.attachmentId)}`;
  const bytes = Buffer.from((await gmail(ctx, "GET", path)).data ?? "", "base64url");
  if (bytes.length > 5_242_880) throw fail("provider_rejected", `the file has ${bytes.length} bytes; this node answers up to 5 MB`);
  return { contentBase64: bytes.toString("base64"), size: bytes.length };
}
