// jira/find-users@1: Finds people by name or email, for their accountId.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { query: string; limit?: number };
type Output = { users: { accountId: string; name: string; email: string | null; active: boolean }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.query.trim()) throw fail("invalid_input", "query is empty");
  const { data } = await call(ctx, "GET", "/rest/api/3/user/search", { query: { query: input.query, maxResults: input.limit } });
  const people = data.filter((u: any) => u.accountType !== "app");
  return { users: people.map((u: any) => ({ accountId: u.accountId, name: u.displayName ?? "", email: u.emailAddress || null, active: Boolean(u.active) })) };
}
