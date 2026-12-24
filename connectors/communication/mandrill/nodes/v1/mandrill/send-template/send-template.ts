// mandrill/send-template@1: Sends a template to one person.
// Mailchimp Transactional takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx, accepted, address } from "../lib/client.ts";

type Input = {
  template: string;
  to: string;
  from?: string;
  subject?: string;
  variables?: Record<string, unknown>;
  language?: "mailchimp" | "handlebars";
};
type Output = { status: "sent" | "maybe_sent"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const from = input.from ? address(input.from) : undefined;
  const message = {
    from_email: from?.email, from_name: from?.name, to: [{ ...address(input.to), type: "to" }], subject: input.subject, merge_language: input.language,
    global_merge_vars: Object.entries(input.variables ?? {}).map(([name, content]) => ({ name, content })),
  };
  const { data } = await call(ctx, "POST", "/messages/send-template", { json: { template_name: input.template, template_content: [], message }, write: true });
  return { status: "sent", id: accepted(data) };
}
