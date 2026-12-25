// mandrill/send-email@1: Sends one e-mail.
// Mailchimp Transactional takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, fail, type Ctx, accepted, address } from "../lib/client.ts";

type Input = {
  to: string[];
  from: string;
  subject: string;
  html?: string;
  text?: string;
  replyTo?: string;
  cc?: string[];
  bcc?: string[];
  attachments?: { filename: string; contentBase64: string; contentType?: string; contentId?: string }[];
  headers?: Record<string, string>;
  tags?: Record<string, unknown>;
};
type Output = { status: "sent" | "maybe_sent"; id: string; provider: "mandrill" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", id: "", provider: "mandrill" };
  if (input.html === undefined && input.text === undefined) throw fail("invalid_input", "give html, text or both");
  const from = address(input.from);
  const people = (list: string[] | undefined, type: string) => (list ?? []).map((x) => ({ ...address(x), type }));
  const files = input.attachments;
  const file = (x: NonNullable<typeof files>[number]) => ({ type: x.contentType ?? "application/octet-stream", name: x.filename, content: x.contentBase64 });
  const message = {
    from_email: from.email, from_name: from.name, to: [...people(input.to, "to"), ...people(input.cc, "cc"), ...people(input.bcc, "bcc")], subject: input.subject, html: input.html,
    text: input.text, headers: input.replyTo || input.headers ? { ...input.headers, ...(input.replyTo && { "Reply-To": input.replyTo }) } : undefined, metadata: input.tags, preserve_recipients: input.to.length > 1 || Boolean(input.cc?.length) || undefined,
    attachments: files?.filter((x) => !x.contentId).map(file), images: files?.filter((x) => x.contentId).map((x) => ({ ...file(x), name: x.contentId })),
  };
  return { status: "sent", id: accepted((await call(ctx, "POST", "/messages/send", { json: { message }, write: true })).data), provider: "mandrill" };
}
