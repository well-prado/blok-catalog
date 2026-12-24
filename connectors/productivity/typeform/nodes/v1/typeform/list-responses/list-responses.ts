// typeform/list-responses@1: Lists a form's finished responses, the newest first.
import { call, type Ctx, responseOf } from "../lib/client.ts";

type Input = { formId: string; since?: string; until?: string; query?: string; limit?: number; before?: string };
type Output = {
  responses: { responseId: string; submittedAt: string; answers: { fieldId: string; ref: string; type: string; value: unknown }[]; hidden: unknown; score: number | null }[];
  total: number;
  before: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const limit = input.limit ?? 25;
  const { data } = await call(ctx, "GET", `/forms/${encodeURIComponent(input.formId)}/responses`, { query: { page_size: limit, since: input.since, until: input.until, query: input.query, before: input.before } });
  return { responses: data.items.map(responseOf), total: data.total_items, before: data.items.length === limit ? data.items.at(-1).token : null };
}
