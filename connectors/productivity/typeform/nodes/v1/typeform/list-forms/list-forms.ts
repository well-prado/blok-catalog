// typeform/list-forms@1: Lists the forms.
import { call, type Ctx } from "../lib/client.ts";

type Input = { search?: string; page?: number; limit?: number };
type Output = {
  forms: { formId: string; title: string; updatedAt: string; url: string }[];
  total: number;
  pages: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/forms", { query: { search: input.search, page: input.page ?? 1, page_size: input.limit ?? 50 } });
  const forms = data.items.map((f: any) => ({ formId: f.id, title: f.title, updatedAt: f.last_updated_at, url: f._links?.display ?? "" }));
  return { forms, total: data.total_items, pages: data.page_count };
}
