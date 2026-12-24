// gmail/send@1: sends an email (users.messages.send) as an RFC 2822 message, base64url-encoded in `raw`.
// Gmail takes no idempotency key, so a step that has started before (ctx.stepStarts > 1: a crash or timeout after it
// began) sends nothing and answers maybe_sent.
import { gmail, type GmailCtx } from "../lib/gmail.ts";
import { mail, type Addresses, type Attachment } from "../lib/mime.ts";

type Input = {
  to: Addresses;
  subject: string;
  text?: string;
  html?: string;
  cc?: Addresses;
  bcc?: Addresses;
  replyTo?: string;
  from?: string;
  attachments?: Attachment[];
};
type Output = { status: "sent" | "maybe_sent"; to: string; messageId?: string; threadId?: string; id: string; provider: "gmail" };

export default async function execute(input: Input, ctx: GmailCtx): Promise<Output> {
  if (!ctx.connections?.gmail?.accessToken) throw new Error("the gmail connection has no accessToken field");
  const { to, raw } = mail(input);
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", to, id: "", provider: "gmail" };

  const got = await gmail(ctx, "POST", "/gmail/v1/users/me/messages/send", { raw }, "; the message may have been sent");
  return { status: "sent", to, messageId: got?.id, threadId: got?.threadId, id: String(got?.id ?? ""), provider: "gmail" };
}
