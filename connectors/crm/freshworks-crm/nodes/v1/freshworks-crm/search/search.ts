// freshworks-crm/search@1: Finds contacts, accounts and deals by words in their name or e-mail.
import { call, type Ctx } from "../lib/client.ts";

type Input = { query: string; kinds?: ("contact" | "sales_account" | "deal" | "user")[]; limit?: number };
type Output = { results: { id: string; kind: string; name: string; email: string | null }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/api/search", { query: { q: input.query, include: (input.kinds ?? ["contact", "sales_account", "deal"]).join(","), per_page: input.limit ?? 25 } });
  return { results: data.map((x: any) => ({ id: String(x.id), kind: x.type, name: x.name ?? "", email: x.email ?? null })) };
}
