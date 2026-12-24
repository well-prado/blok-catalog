// securityscorecard/get-company@1: Reads a company's grade and score.
import { call, type Ctx, companyOf } from "../lib/client.ts";

type Input = { domain: string };
type Output = {
  domain: string;
  name: string;
  grade: string | null;
  score: number | null;
  industry: string | null;
  change30Days: number | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/companies/${encodeURIComponent(input.domain)}`);
  return { ...companyOf(data), change30Days: data.last30day_score_change ?? null };
}
