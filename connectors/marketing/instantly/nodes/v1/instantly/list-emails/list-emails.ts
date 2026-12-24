// instantly/list-emails@1: Lists the e-mails sent and received, newest first.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  campaignId?: string;
  leadEmail?: string;
  type?: "received" | "sent" | "manual";
  unread?: boolean;
  after?: string;
  limit?: number;
};
type Output = {
  emails: { id: string; threadId: string | null; subject: string; from: string | null; to: string; text: string | null; html: string | null; leadEmail: string | null; campaignId: string | null; mailbox: string; at: string }[];
  next: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/api/v2/emails", {
    query: { campaign_id: input.campaignId, lead: input.leadEmail, email_type: input.type, is_unread: input.unread, limit: input.limit, starting_after: input.after },
  });
  return {
    emails: data.items.map((m: any) => ({
      id: m.id, threadId: m.thread_id ?? null, subject: m.subject, from: m.from_address_email ?? null, to: m.to_address_email_list, text: m.body?.text ?? null, html: m.body?.html ?? null,
      leadEmail: m.lead ?? null, campaignId: m.campaign_id ?? null, mailbox: m.eaccount, at: m.timestamp_email,
    })),
    next: data.next_starting_after ?? null,
  };
}
