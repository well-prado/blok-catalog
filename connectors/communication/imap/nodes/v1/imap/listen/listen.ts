// imap/listen@1: the source of a stream that runs a workflow for each message that arrives in a mailbox. The server says so
// at once (IDLE); the last uid stored is the cursor, so what arrived while nobody listened comes too. Marks nothing as seen.
import { fail, headerOf, inMailbox, type Ctx } from "../lib/imap.ts";

type Input = { mailbox?: string };
type Cursor = { mailbox: string; uidValidity: string; lastUid: number };
type Message = { id: string; value: unknown };
type SourceCtx = Ctx & {
  cursor?: unknown; listenMs?: number; deliver?: (messages: Message[], cursor?: unknown) => Promise<number>;
  log?: { warn: (message: string, fields?: Record<string, unknown>) => void };
};

const LISTEN_MS = 5 * 60_000; // then it returns and the host calls it again; a test shortens it
const LOOK_MS = 50_000; // looks by itself too: a server without IDLE, or a notice that got lost
const BATCH = 100;

export default async function execute(input: Input, ctx: SourceCtx): Promise<{}> {
  const until = Date.now() + (ctx.listenMs ?? LISTEN_MS);
  const mailbox = input.mailbox ?? "INBOX";
  return inMailbox(ctx, { mailbox, readOnly: true }, async (imap, uidValidity) => {
    let news = true;
    let closed = false;
    let wake = () => {};
    imap.on("exists", () => ((news = true), wake()));
    imap.on("close", () => ((closed = true), wake()));

    let cursor = ctx.cursor as Cursor | null | undefined;
    const now = (): Cursor => ({ mailbox, uidValidity, lastUid: (imap.mailbox ? imap.mailbox.uidNext : 1) - 1 });
    if (cursor?.mailbox !== mailbox) cursor = now();
    else if (cursor.uidValidity !== uidValidity) {
      ctx.log?.warn("the server renumbered the mailbox: this listener starts again from now", { mailbox });
      cursor = now();
    }
    await ctx.deliver!([], cursor); // listening: clears the last failure
    for (;;) {
      if (closed) throw fail("upstream_unavailable", "the connection to the IMAP server closed");
      if (news) {
        news = false;
        const after: number = cursor.lastUid;
        // "n:*" always holds the last message, even one below n.
        const found = ((await imap.search({ uid: `${after + 1}:*` }, { uid: true })) || []).filter((uid) => uid > after).sort((a, b) => a - b);
        const uids = found.slice(0, BATCH);
        if (uids.length) {
          const values: ReturnType<typeof headerOf>[] = [];
          for await (const m of imap.fetch(uids, { uid: true, envelope: true, flags: true, size: true, internalDate: true }, { uid: true })) values.push(headerOf(m));
          values.sort((a, b) => a.uid - b.uid);
          cursor = { mailbox, uidValidity, lastUid: uids.at(-1)! };
          await ctx.deliver!(values.map((v) => ({ id: `${mailbox}:${uidValidity}:${v.uid}`, value: { ...v, mailbox, uidValidity } })), cursor);
          news ||= found.length > uids.length;
        }
      }
      const left = until - Date.now();
      if (left <= 0) return {};
      if (news || closed) continue;
      const timer = setTimeout(() => ((news = true), wake()), Math.min(left, LOOK_MS));
      const woken = new Promise<void>((resolve) => (wake = resolve));
      imap.idle().catch(() => {}); // the next command ends it; a lost connection says "close"
      await woken;
      clearTimeout(timer);
    }
  });
}
