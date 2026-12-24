// imap/list-messages@1: the messages of a mailbox that match a filter, without their bodies, oldest first. A cron that
// passes the last uid it saw as afterUid gets only what arrived since.
import { addresses, flagsOf, inMailbox, iso, type Address, type Ctx, type SearchObject } from "../lib/imap.ts";

type Input = {
  mailbox?: string; uidValidity?: string; afterUid?: number; unseen?: boolean; from?: string; to?: string; subject?: string;
  text?: string; since?: string; before?: string; newest?: boolean; limit?: number;
};
type Message = {
  uid: number; messageId: string | null; subject: string; from: Address[]; to: Address[]; date: string | null;
  receivedAt: string | null; size: number; flags: string[];
};
type Output = { messages: Message[]; uidValidity: string; lastUid: number; more: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const after = input.afterUid ?? 0;
  const limit = input.limit ?? 50;
  const query: SearchObject = { uid: `${after + 1}:*` };
  if (input.unseen) query.seen = false;
  for (const k of ["from", "to", "subject", "since", "before"] as const) if (input[k]) query[k] = input[k];
  if (input.text) query.body = input.text;
  return inMailbox(ctx, { ...input, readOnly: true }, async (imap, uidValidity) => {
    // "n:*" always holds the last message, even one below n.
    const found = ((await imap.search(query, { uid: true })) || []).filter((uid) => uid > after).sort((a, b) => a - b);
    const uids = input.newest ? found.slice(-limit) : found.slice(0, limit);
    const messages: Message[] = [];
    if (uids.length)
      for await (const m of imap.fetch(uids, { uid: true, envelope: true, flags: true, size: true, internalDate: true }, { uid: true }))
        messages.push({
          uid: m.uid, messageId: m.envelope?.messageId ?? null, subject: m.envelope?.subject ?? "", from: addresses(m.envelope?.from),
          to: addresses(m.envelope?.to), date: iso(m.envelope?.date), receivedAt: iso(m.internalDate), size: m.size ?? 0, flags: flagsOf(m.flags),
        });
    messages.sort((a, b) => a.uid - b.uid);
    return { messages, uidValidity, lastUid: messages.at(-1)?.uid ?? after, more: found.length > uids.length };
  });
}
