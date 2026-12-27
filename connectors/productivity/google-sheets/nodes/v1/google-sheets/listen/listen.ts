// google-sheets/listen@1: the source of a stream that runs a workflow for each row added below the last one of a tab, by
// the names in row 1. The content of the last row it saw tells it where to go on when rows above were deleted.
import { createHash } from "node:crypto";
import { sheets, tab, valuesPath, type SheetsCtx } from "../lib/sheets.ts";
import { poll, type PollCtx } from "../lib/poll.ts";

type Input = { spreadsheetId: string; sheet: string; everySeconds?: number };
type State = { row: number; print: string; from: string; count: number }; // the last row seen; from and count make the ids

const print = (cells: unknown[] = []) => createHash("sha256").update(JSON.stringify(cells.map(String))).digest("hex").slice(0, 16);

export default async function execute(input: Input, ctx: SheetsCtx & PollCtx): Promise<{ nextAt: number }> {
  const read = async (range: string): Promise<string[][]> =>
    (await sheets(ctx, "GET", valuesPath(input.spreadsheetId, `${tab(input.sheet)}${range}`))).values ?? [];
  const below = (row: number) =>
    read(`!A${row}:ZZZ`).catch((e) => {
      if (/exceeds grid limits/i.test(e?.message)) return []; // the tab has fewer rows now
      throw e;
    });

  // The rows after the last one seen, and the number of the first of them.
  async function added(s: State): Promise<{ rows: string[][]; first: number; last?: string[] }> {
    const near = await below(s.row);
    if (near.length && (s.row === 1 || print(near[0]) === s.print)) return { rows: near.slice(1), first: s.row + 1, last: near.at(-1) };
    const all = await read("");
    const moved = all.findLastIndex((cells) => print(cells) === s.print);
    const seen = moved > 0 ? moved + 1 : Math.min(s.row, Math.max(all.length, 1)); // not there: it was edited, or deleted
    return { rows: all.slice(seen), first: seen + 1, last: all.at(-1) };
  }

  return poll<State>(ctx, {
    of: ["google-sheets", input.spreadsheetId, input.sheet],
    everySeconds: input.everySeconds ?? 60,
    start: async () => {
      const all = await read("");
      return { row: Math.max(all.length, 1), print: print(all.at(-1)), from: crypto.randomUUID().slice(0, 8), count: 0 };
    },
    look: async (s) => {
      const { rows, first, last } = await added(s);
      const state = { ...s, row: first - 1 + rows.length, print: print(last), count: s.count + rows.length };
      if (!rows.length) return { messages: [], state };
      const columns = ((await read("!1:1"))[0] ?? []).map(String);
      const messages = rows.map((cells, i) => ({
        id: `${s.from}-${s.count + i}`,
        value: { row: first + i, values: Object.fromEntries(columns.map((c, x) => [c, String(cells[x] ?? "")])) },
      }));
      return { messages: messages.filter((_, i) => rows[i]!.length), state };
    },
  });
}
