// hunter/verify-email@1: Checks whether an address takes mail. A check still running answers done false: ask
// again.
import { call, type Ctx } from "../lib/client.ts";

type Input = { email: string };
type Output = { done: boolean; verification: string | null; score: number | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  // Hunter answers 202 while the check is still running.
  const { status, data } = await call(ctx, "GET", "/v2/email-verifier", { query: { email: input.email } });
  if (status === 202) return { done: false, verification: null, score: null };
  return { done: true, verification: data.data.status, score: data.data.score ?? null };
}
