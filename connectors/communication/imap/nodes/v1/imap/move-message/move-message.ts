// imap/move-message@1: moves a message to another mailbox. A step that has started before and no longer finds the
// message answers maybe_moved: its first start most likely moved it.
import { fail, inMailbox, type Ctx } from "../lib/imap.ts";

type Input = { uid: number; to: string; mailbox?: string; uidValidity?: string };
type Output = { status: "moved" | "maybe_moved"; uid?: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return inMailbox(ctx, input, async (imap) => {
    const uid = String(input.uid);
    if (!(await imap.fetchOne(uid, { uid: true }, { uid: true }))) {
      if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_moved" };
      throw fail("not_found", `no message with uid ${uid}`);
    }
    const moved = await imap.messageMove(uid, input.to, { uid: true });
    if (!moved) throw fail("not_found", `the message could not be moved: is there a mailbox "${input.to}"?`);
    const now = moved.uidMap?.get(input.uid);
    return now ? { status: "moved", uid: now } : { status: "moved" }; // only a server with UIDPLUS says the new uid
  });
}
