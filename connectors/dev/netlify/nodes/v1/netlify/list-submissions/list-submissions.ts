// netlify/list-submissions@1: Lists what people sent through a site's forms.
import { call, type Ctx } from "../lib/client.ts";

type Input = { siteId: string; limit?: number; page?: number };
type Output = {
  submissions: { id: string; email: string | null; name: string | null; data: unknown; createdAt: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/sites/${encodeURIComponent(input.siteId)}/submissions`, { query: { per_page: input.limit ?? 50, page: input.page } });
  return { submissions: data.map((x: any) => ({ id: x.id, email: x.email ?? null, name: x.name ?? null, data: x.data ?? {}, createdAt: x.created_at })) };
}
