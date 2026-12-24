// asana/list-projects@1: Lists a workspace's projects that are not archived.
import { call, type Ctx } from "../lib/client.ts";

type Input = { workspaceId: string; limit?: number; offset?: string };
type Output = { projects: { id: string; name: string }[]; offset: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/projects", { query: { workspace: input.workspaceId, archived: false, limit: input.limit ?? 50, offset: input.offset } });
  return { projects: data.data.map((p: any) => ({ id: p.gid, name: p.name })), offset: data.next_page?.offset ?? null };
}
