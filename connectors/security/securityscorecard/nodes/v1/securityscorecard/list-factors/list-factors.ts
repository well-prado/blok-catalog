// securityscorecard/list-factors@1: Lists what a company's score is made of (network, patches, e-mail and so on),
// with the kinds of problem in each.
import { call, type Ctx } from "../lib/client.ts";

type Input = { domain: string; severity?: "positive" | "info" | "low" | "medium" | "high" };
type Output = {
  factors: { name: string; grade: string | null; score: number | null; issues: { type: string; severity: string; count: number }[] }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/companies/${encodeURIComponent(input.domain)}/factors`, { query: { severity: input.severity } });
  const factors = data.entries.map((x: any) => ({
    name: x.name, grade: x.grade ?? null, score: x.score ?? null, issues: (x.issue_summary ?? []).map((y: any) => ({ type: y.type, severity: y.severity, count: y.count ?? 0 })),
  }));
  return { factors };
}
