// securityscorecard/remove-from-portfolio@1: Takes a company out of a portfolio.
import { call, type Ctx } from "../lib/client.ts";

type Input = { portfolioId: string; domain: string };
type Output = { status: "removed" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "DELETE", `/portfolios/${encodeURIComponent(input.portfolioId)}/companies/${encodeURIComponent(input.domain)}`, { write: true });
  return { status: "removed" };
}
