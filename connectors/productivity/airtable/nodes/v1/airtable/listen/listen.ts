// airtable/listen@1: the source of a stream that runs a workflow for each new record of a table, or each change of one
// when the table has a "last modified time" field.
import { call, fail, tablePath, type Ctx } from "../lib/client.ts";
import { nowWindow, poll, unseen, type PollCtx, type Window } from "../lib/poll.ts";

type Input = { baseId: string; table: string; view?: string; modifiedField?: string; everySeconds?: number };

const LATE_MS = 10 * 60_000; // how late a record may show up in a list

export default async function execute(input: Input, ctx: Ctx & PollCtx): Promise<{ nextAt: number }> {
  const field = input.modifiedField;
  if (field && /[{}]/.test(field)) throw fail("invalid_input", "modifiedField may not have { or } in its name");
  const atOf = (r: any) => {
    const at = Date.parse(field ? r.fields?.[field] : r.createdTime);
    if (Number.isNaN(at)) throw fail("invalid_input", `the field "${field}" of ${r.id} holds no time: name a field of the type "last modified time"`);
    return at;
  };
  const idOf = (r: any) => (field ? `${r.id}:${r.fields[field]}` : String(r.id));
  const look = async (w: Window) => {
    const now = Date.now();
    const formula = `IS_AFTER(${field ? `{${field}}` : "CREATED_TIME()"}, DATETIME_PARSE("${new Date(w.at - LATE_MS).toISOString()}"))`;
    const records: any[] = [];
    for (let offset: string | undefined; ; ) {
      const { data } = await call(ctx, "GET", tablePath(input), { query: { filterByFormula: formula, view: input.view, pageSize: 100, offset } });
      records.push(...data.records);
      if (!(offset = data.offset)) break;
    }
    records.sort((a, b) => atOf(a) - atOf(b));
    const { fresh, window } = unseen(w, records, (r) => ({ id: idOf(r), at: atOf(r) }), now, LATE_MS);
    return { messages: fresh.map((r) => ({ id: idOf(r), value: { id: r.id, createdTime: r.createdTime, fields: r.fields } })), state: window };
  };
  // The first look only notes what is already there.
  const start = async () => (await look(nowWindow())).state;
  return poll<Window>(ctx, { of: ["airtable", input.baseId, input.table, input.view ?? "", field ?? ""], everySeconds: input.everySeconds ?? 300, start, look });
}
