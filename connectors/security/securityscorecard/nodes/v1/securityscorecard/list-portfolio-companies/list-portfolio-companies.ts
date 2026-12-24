// securityscorecard/list-portfolio-companies@1: Lists a portfolio's companies with their grades.
import { call, type Ctx, companyOf } from "../lib/client.ts";

type Input = { portfolioId: string; grade?: "A" | "B" | "C" | "D" | "F" };
type Output = {
  companies: { domain: string; name: string; grade: string | null; score: number | null; industry: string | null; change30Days: number | null }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/portfolios/${encodeURIComponent(input.portfolioId)}/companies`, { query: { grade: input.grade } });
  return { companies: data.entries.map((x: any) => ({ ...companyOf(x), change30Days: x.last30days_score_change ?? null })), total: data.total };
}
