// mailjet/send-email@1: Sends one e-mail.
// Mailjet takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, fail, type Ctx } from "../lib/client.ts";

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
type Output = { status: "sent" | "maybe_sent"; id: string; provider: "mailjet" };

const address = (x: string) => {
  const [, name, email] = /^\s*(.*?)\s*<([^<>]+)>\s*$/.exec(x) ?? [];
  return email ? { Email: email, ...(name ? { Name: name.replace(/^"|"$/g, "") } : {}) } : { Email: x.trim() };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", id: "", provider: "mailjet" };
  if (input.html === undefined && input.text === undefined) throw fail("invalid_input", "give html, text or both");
  const { campaign, ...tags } = (input.tags ?? {}) as Record<string, string>;
  const files = input.attachments?.map((x) => ({ Filename: x.filename, Base64Content: x.contentBase64, ContentType: x.contentType ?? "application/octet-stream", ContentID: x.contentId }));
  const message = {
    From: address(input.from), To: input.to.map(address), Cc: input.cc?.map(address), Bcc: input.bcc?.map(address), ReplyTo: input.replyTo && address(input.replyTo),
    Subject: input.subject, HTMLPart: input.html, TextPart: input.text, CustomCampaign: campaign, EventPayload: Object.keys(tags).length ? JSON.stringify(tags) : undefined,
    Headers: input.headers, Attachments: files?.filter((x) => !x.ContentID), InlinedAttachments: files?.filter((x) => x.ContentID),
  };
  const { data } = await call(ctx, "POST", "/v3.1/send", { json: { Messages: [message] }, write: true });
  return { status: "sent", id: String(data.Messages[0].To[0].MessageID), provider: "mailjet" };
}
