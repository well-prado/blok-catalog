// notion/list-users@1: Lists the workspace's people and bots.
import { call, type Ctx } from "../lib/client.ts";

type Input = { pageSize?: number; startCursor?: string };
type Output = {
  users: { id: string; name: string | null; type: string; email: string | null }[];
  nextCursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/v1/users", { query: { page_size: input.pageSize, start_cursor: input.startCursor } });
  const users = data.results.map((u: any) => ({ id: u.id, name: u.name ?? null, type: u.type ?? "person", email: u.person?.email ?? null }));
  return { users, nextCursor: data.next_cursor ?? null };
}
