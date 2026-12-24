// google-admin/list-users@1: Lists or searches the account's users, a page at a time.
import { call, type Ctx, userOf } from "../lib/client.ts";

type Input = { query?: string; limit?: number; cursor?: string };
type Output = {
  users: { id: string; email: string; firstName: string; lastName: string; suspended: boolean; admin: boolean; orgUnit: string; lastLoginAt: string | null }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/admin/directory/v1/users", {
    query: { customer: "my_customer", query: input.query, maxResults: input.limit ?? 100, orderBy: "email", pageToken: input.cursor },
  });
  return { users: (data.users ?? []).map(userOf), cursor: data.nextPageToken ?? null };
}
