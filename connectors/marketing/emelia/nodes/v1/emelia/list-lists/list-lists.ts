// emelia/list-lists@1: Lists the contact lists.
import { call, type Ctx } from "../lib/client.ts";

type Input = { search?: string; page?: number; limit?: number };
type Output = { lists: { listId: string; name: string; contacts: number; emails: number }[]; total: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/lists/list", { query: { page: input.page ?? 1, limit: input.limit ?? 50, search: input.search } });
  return { lists: data.items.map((x: any) => ({ listId: x._id, name: x.name, contacts: x.numberOfContacts ?? 0, emails: x.numberOfEmails ?? 0 })), total: data.total };
}
