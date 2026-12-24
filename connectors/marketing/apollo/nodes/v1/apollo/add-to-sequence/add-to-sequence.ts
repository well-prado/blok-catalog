// apollo/add-to-sequence@1: Puts contacts in a sequence, which writes to them from a mailbox. One already in it is
// skipped, not written to twice.
import { call, type Ctx } from "../lib/client.ts";

type Input = { sequenceId: string; contactIds: string[]; mailboxId: string; evenIfInOthers?: boolean };
type Output = { added: string[]; skipped: { contactId: string; reason: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const sequence = encodeURIComponent(input.sequenceId);
  const { data } = await call(ctx, "POST", `/emailer_campaigns/${sequence}/add_contact_ids`, {
    query: {
      emailer_campaign_id: input.sequenceId, "contact_ids[]": input.contactIds, send_email_from_email_account_id: input.mailboxId, sequence_active_in_other_campaigns: input.evenIfInOthers,
    },
  });
  return {
    added: data.contacts.map((c: any) => c.id),
    skipped: Object.entries<any>(data.skipped_contact_ids ?? {}).map(([contactId, reason]) => ({ contactId, reason: String(reason) })),
  };
}
