// clockify/list-projects@1: Lists the workspace's projects.
import { call, type Ctx, workspace } from "../lib/client.ts";

type Input = { name?: string; archived?: boolean; page?: number; limit?: number };
type Output = {
  projects: { id: string; name: string; clientId: string | null; billable: boolean; archived: boolean }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `${workspace(ctx)}/projects`, { query: { name: input.name, archived: input.archived, page: input.page, "page-size": input.limit ?? 50 } });
  return { projects: data.map((p: any) => ({ id: p.id, name: p.name, clientId: p.clientId || null, billable: p.billable === true, archived: p.archived === true })) };
}
