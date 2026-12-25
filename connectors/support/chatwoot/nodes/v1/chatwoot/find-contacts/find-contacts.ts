// chatwoot/find-contacts@1: Finds contacts by name, e-mail, phone or identifier.
import { call, type Ctx, contactOf } from "../lib/client.ts";

type Input = { query: string; page?: number };
type Output = {
  contacts: { id: number; name: string | null; email: string | null; phone: string | null; identifier: string | null; customAttributes: unknown; createdAt: string }[];
  total: number;
  more: boolean;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/contacts/search", { query: { q: input.query, page: input.page ?? 1 } });
  const page = input.page ?? 1;
  return { contacts: data.payload.map(contactOf), total: data.meta.count, more: data.meta.has_more ?? data.meta.count > page * 15 };
}
