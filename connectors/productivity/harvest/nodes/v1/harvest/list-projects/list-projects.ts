// harvest/list-projects@1: Lists the projects, a page at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = { active?: boolean; limit?: number; page?: number };
type Output = {
  projects: { id: number; name: string; code: string; client: string; active: boolean }[];
  more: boolean;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/projects", { query: { is_active: input.active, per_page: input.limit ?? 100, page: input.page } });
  return {
    projects: data.projects.map((p: any) => ({ id: p.id, name: p.name, code: p.code ?? "", client: p.client?.name ?? "", active: p.is_active })), more: data.next_page !== null,
  };
}
