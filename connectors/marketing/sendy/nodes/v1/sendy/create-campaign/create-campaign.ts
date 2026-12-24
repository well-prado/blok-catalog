// sendy/create-campaign@1: Writes a campaign as a draft of a brand, or sends it to lists right away.
// Sendy takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, fail, type Ctx, lineOf, refuse } from "../lib/client.ts";

type Input = {
  fromName: string;
  fromEmail: string;
  replyTo?: string;
  subject: string;
  html: string;
  text?: string;
  title?: string;
  brandId?: string;
  sendToLists?: string[];
};
type Output = { status: "drafted" | "sending" | "maybe_created" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const send = Boolean(input.sendToLists?.length);
  if (!send && !input.brandId) throw fail("invalid_input", "a draft needs brandId; to send, give sendToLists");
  const { bytes } = await call(ctx, "POST", "/api/campaigns/create.php", {
    form: {
      from_name: input.fromName, from_email: input.fromEmail, reply_to: input.replyTo ?? input.fromEmail, title: input.title ?? input.subject, subject: input.subject, plain_text: input.text,
      html_text: input.html, list_ids: input.sendToLists?.join(","), brand_id: input.brandId, send_campaign: send ? 1 : 0,
    },
    write: true,
  });
  const line = lineOf(bytes);
  if (!/^campaign created/i.test(line)) throw refuse(line);
  return { status: send ? "sending" : "drafted" };
}
