// mailchimp/create-campaign@1: Writes an email campaign for an audience, ready to look at and to send.
// Mailchimp takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  listId: string;
  subject: string;
  fromName: string;
  replyTo: string;
  html: string;
  previewText?: string;
  title?: string;
  segmentId?: number;
};
type Output = { status: "created" | "maybe_created"; campaignId?: string; archiveUrl?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/3.0/campaigns", {
    json: {
      type: "regular", recipients: { list_id: input.listId, segment_opts: input.segmentId && { saved_segment_id: input.segmentId } },
      settings: { subject_line: input.subject, preview_text: input.previewText, title: input.title ?? input.subject, from_name: input.fromName, reply_to: input.replyTo },
    },
    write: true,
  });
  await call(ctx, "PUT", `/3.0/campaigns/${encodeURIComponent(data.id)}/content`, { json: { html: input.html }, write: true });
  return { status: "created", campaignId: data.id, archiveUrl: data.archive_url };
}
