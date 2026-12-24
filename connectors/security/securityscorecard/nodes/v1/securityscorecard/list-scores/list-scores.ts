// securityscorecard/list-scores@1: Lists a company's score over time.
import { call, type Ctx } from "../lib/client.ts";

type Input = { domain: string; from?: string; to?: string; every?: "daily" | "weekly" | "calendar_monthly" };
type Output = { scores: { date: string; score: number }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/companies/${encodeURIComponent(input.domain)}/history/score`, { query: { from: input.from, to: input.to, timing: input.every } });
  return { scores: data.entries.map((x: any) => ({ date: x.date, score: x.score })) };
}
