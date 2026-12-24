// hunter/find-email@1: Finds the most likely e-mail of a person at a company's domain.
import { call, type Ctx } from "../lib/client.ts";

type Input = { domain: string; firstName: string; lastName: string };
type Output = { email: string | null; score: number | null; position: string | null; verification: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/v2/email-finder", { query: { domain: input.domain, first_name: input.firstName, last_name: input.lastName } });
  const found = data.data ?? {};
  return { email: found.email ?? null, score: found.score ?? null, position: found.position ?? null, verification: found.verification?.status ?? null };
}
