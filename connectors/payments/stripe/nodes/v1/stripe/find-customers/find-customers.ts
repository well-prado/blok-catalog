// stripe/find-customers@1: Lists customers, the newest first, or the ones with an email.
import { get, type Ctx } from "../lib/client.ts";

type Input = { email?: string; limit?: number; cursor?: string };
type Output = {
  customers: { customerId: string; email: string | null; name: string | null; phone: string | null; metadata: unknown; created: number }[];
  nextCursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const res = await get(ctx, "/v1/customers", { email: input.email, limit: input.limit ?? 20, starting_after: input.cursor });
  const customers = res.data.map((c: any) => ({ customerId: c.id, email: c.email ?? null, name: c.name ?? null, phone: c.phone ?? null, metadata: c.metadata ?? {}, created: c.created }));
  return { customers, nextCursor: res.has_more ? res.data.at(-1).id : null };
}
