// securityscorecard/add-to-portfolio@1: Puts a company in a portfolio. One already in it stays.
import { call, type Ctx, companyOf } from "../lib/client.ts";

type Input = { portfolioId: string; domain: string };
type Output = {
  company: { domain: string; name: string; grade: string | null; score: number | null; industry: string | null };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PUT", `/portfolios/${encodeURIComponent(input.portfolioId)}/companies/${encodeURIComponent(input.domain)}`);
  return { company: companyOf(data) };
}
