// gmail/create-draft@1: Writes a draft for a person to check and send.
// Gmail takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { gmail, type GmailCtx as Ctx } from "../lib/gmail.ts";
import { mail } from "../lib/mime.ts";

type Input = {
  to: string;
  subject: string;
  text?: string;
  html?: string;
  cc?: string;
  bcc?: string;
  attachments?: { filename: string; contentBase64: string; contentType?: string }[];
};
type Output = { status: "created" | "maybe_created"; draftId?: string; messageId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { raw } = mail(input);
  const got = await gmail(ctx, "POST", "/gmail/v1/users/me/drafts", { message: { raw } }, "; the draft may have been created");
  return { status: "created", draftId: got.id, messageId: got.message?.id };
}
