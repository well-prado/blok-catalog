// typeform/list-new-responses@1: Lists the responses sent since the run before, the oldest first, for a workflow
// that runs on a schedule. The first run answers nothing and the cursor to keep.
import { call, fail, type Ctx, responseOf } from "../lib/client.ts";

type Input = { formId: string; cursor?: string };
type Output = {
  responses: { responseId: string; submittedAt: string; answers: { fieldId: string; ref: string; type: string; value: unknown }[]; hidden: unknown; score: number | null }[];
  cursor: string;
  more: boolean;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const LIMIT = 1000;
  const path = `/forms/${encodeURIComponent(input.formId)}/responses`;
  // The cursor: the last response's second, and the ids already answered in it, since Typeform filters by whole seconds.
  const [since = "", seen = ""] = (input.cursor ?? "").split("|");
  if (!input.cursor) {
    const { data } = await call(ctx, "GET", path, { query: { page_size: 1 } });
    const last = data.items[0];
    const now = (ctx as { now?: number }).now ?? Date.now();
    return { responses: [], cursor: last ? `${last.submitted_at}|${last.token}` : `${new Date(now).toISOString().slice(0, 19)}Z|`, more: false };
  }
  if (Number.isNaN(Date.parse(since))) throw fail("invalid_input", "cursor is not one this node answered");
  const { data } = await call(ctx, "GET", path, { query: { page_size: LIMIT, since, sort: "submitted_at,asc" } });
  const known = new Set(seen.split(","));
  const fresh = data.items.filter((r: any) => !known.has(r.token));
  const at: string = data.items.at(-1)?.submitted_at ?? since;
  const ids = data.items.filter((r: any) => r.submitted_at === at).map((r: any) => r.token);
  return { responses: fresh.map(responseOf), cursor: `${at}|${[...new Set([...(at === since ? known : []), ...ids])].filter(Boolean).join(",")}`, more: data.items.length === LIMIT };
}
