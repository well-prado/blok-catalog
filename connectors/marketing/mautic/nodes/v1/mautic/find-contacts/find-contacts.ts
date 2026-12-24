// mautic/find-contacts@1: Finds contacts by e-mail or with Mautic's search syntax.
import { call, type Ctx, contactOf } from "../lib/client.ts";

type Input = { email?: string; search?: string; limit?: number; start?: number };
type Output = {
  contacts: { id: number; email: string | null; firstName: string | null; lastName: string | null; points: number }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const byEmail = input.email && { "where[0][col]": "email", "where[0][expr]": "eq", "where[0][val]": input.email };
  const { data } = await call(ctx, "GET", "/api/contacts", { query: { ...byEmail, search: input.search, limit: input.limit ?? 30, start: input.start } });
  return { contacts: Object.values(data.contacts ?? {}).map(contactOf), total: Number(data.total) };
}
