// securityscorecard/list-events@1: Lists what changed a company's score: problems that appeared or were solved,
// and breaches.
import { call, type Ctx } from "../lib/client.ts";

type Input = { domain: string; from?: string; to?: string };
type Output = {
  events: { eventId: string | null; date: string; type: string; issueType: string | null; severity: string | null; factor: string | null; count: number; scoreImpact: number | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/companies/${encodeURIComponent(input.domain)}/history/events/`, { query: { date_from: input.from, date_to: input.to } });
  const events = data.entries.map((x: any) => ({
    eventId: x.id === undefined ? null : String(x.id), date: x.date, type: x.event_type, issueType: x.issue_type ?? null, severity: x.severity ?? null, factor: x.factor ?? null, count: x.issue_count ?? 0, scoreImpact: x.total_score_impact ?? null,
  }));
  return { events };
}
