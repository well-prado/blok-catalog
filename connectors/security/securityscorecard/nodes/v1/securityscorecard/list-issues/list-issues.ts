// securityscorecard/list-issues@1: Lists a company's open problems of some kinds, with where they were seen.
import { call, type Ctx } from "../lib/client.ts";

type Input = { domain: string; types: string[] };
type Output = {
  issues: { type: string; issueId: string | null; domain: string | null; count: number; firstSeenAt: string | null; lastSeenAt: string | null }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/companies/${encodeURIComponent(input.domain)}/active-issues`, { query: { issue_types: input.types.join(",") } });
  const issues = data.issue_types.flatMap((kind: any) =>
    kind.issues.map((x: any) => ({ type: kind.name, issueId: x.issue_id ?? null, domain: x.domain ?? null, count: x.issue_count ?? 1, firstSeenAt: x.first_seen_time ?? null, lastSeenAt: x.last_seen_time ?? null })),
  );
  return { issues, total: data.total_active_issues };
}
