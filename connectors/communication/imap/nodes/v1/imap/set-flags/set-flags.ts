// imap/set-flags@1: marks a message as seen, flagged or answered, or takes a mark off. Doing it twice changes nothing.
import { fail, flagsOf, inMailbox, type Ctx } from "../lib/imap.ts";

type Input = { uid: number; mailbox?: string; uidValidity?: string; seen?: boolean; flagged?: boolean; answered?: boolean };
type Output = { uid: number; flags: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const marks = { "\\Seen": input.seen, "\\Flagged": input.flagged, "\\Answered": input.answered };
  const named = (on: boolean) => Object.entries(marks).flatMap(([flag, want]) => (want === on ? [flag] : []));
  const [add, remove] = [named(true), named(false)];
  if (!add.length && !remove.length) throw fail("invalid_input", "give seen, flagged or answered");
  return inMailbox(ctx, input, async (imap) => {
    const uid = String(input.uid);
    // A server answers OK to a change on a uid it does not have.
    const flags = async () => {
      const m = await imap.fetchOne(uid, { uid: true, flags: true }, { uid: true });
      if (!m) throw fail("not_found", `no message with uid ${uid}`);
      return flagsOf(m.flags);
    };
    await flags();
    if (add.length) await imap.messageFlagsAdd(uid, add, { uid: true });
    if (remove.length) await imap.messageFlagsRemove(uid, remove, { uid: true });
    return { uid: input.uid, flags: await flags() };
  });
}
