// notion/listen@1: the source of a stream that runs a workflow for each new page of a Notion database, or each change of
// one. Notion tells times to the minute, so a change waits for its minute to end: a later one in it would look the same.
import { call, pageOf, type Ctx } from "../lib/client.ts";
import { nowWindow, poll, unseen, type PollCtx, type Window } from "../lib/poll.ts";

type Input = { databaseId: string; on?: "created" | "changed"; filter?: object; everySeconds?: number };

const MINUTE = 60_000;
const LATE_MS = 10 * MINUTE; // how late a page may show up in a query

export default async function execute(input: Input, ctx: Ctx & PollCtx): Promise<{ nextAt: number }> {
  const on = input.on ?? "created";
  const stamp = on === "created" ? "created_time" : "last_edited_time";
  const idOf = (p: any) => (on === "created" ? String(p.id) : `${p.id}:${p.last_edited_time}`);
  const look = async (w: Window) => {
    const now = Date.now();
    const since = { timestamp: stamp, [stamp]: { on_or_after: new Date(w.at - LATE_MS).toISOString() } };
    const pages: any[] = [];
    for (let cursor: string | undefined; ; ) {
      const json = {
        filter: input.filter ? { and: [since, input.filter] } : since, sorts: [{ timestamp: stamp, direction: "ascending" }], page_size: 100, start_cursor: cursor,
      };
      const { data } = await call(ctx, "POST", `/v1/databases/${encodeURIComponent(input.databaseId)}/query`, { json });
      pages.push(...data.results);
      if (!data.has_more) break;
      cursor = data.next_cursor;
    }
    const settled = on === "created" ? pages : pages.filter((p) => Date.parse(p.last_edited_time) + MINUTE <= now);
    const { fresh, window } = unseen(w, settled, (p) => ({ id: idOf(p), at: Date.parse(p[stamp]) }), now, LATE_MS);
    return { messages: fresh.map((p) => ({ id: idOf(p), value: pageOf(p) })), state: window };
  };
  // The first look only notes what is already there.
  const start = async () => (await look(nowWindow())).state;
  return poll<Window>(ctx, { of: ["notion", input.databaseId, on, input.filter ?? null], everySeconds: input.everySeconds ?? 60, start, look });
}
