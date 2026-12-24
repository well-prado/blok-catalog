// sentry/list-issues@1: Lists issues by Sentry's own search, the last seen first.
import { call, type Ctx, issues } from "../lib/client.ts";

type Input = { query?: string; projectId?: string; period?: string; limit?: number; cursor?: string };
type Output = {
  issues: { id: string; shortId: string; title: string; culprit: string; level: string; issueStatus: string; events: number; users: number; firstSeen: string; lastSeen: string; project: string; url: string }[];
  cursor: string | null;
};

const issueOf = (x: any) => ({
  id: x.id, shortId: x.shortId, title: x.title, culprit: x.culprit ?? "", level: x.level, issueStatus: x.status, events: Number(x.count ?? 0), users: x.userCount ?? 0, firstSeen: x.firstSeen,
  lastSeen: x.lastSeen, project: x.project?.slug ?? "", url: x.permalink,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "GET", `${issues(ctx)}/`, {
    query: { query: input.query ?? "is:unresolved", project: input.projectId, statsPeriod: input.period ?? "14d", sort: "date", limit: input.limit ?? 25, cursor: input.cursor },
  });
  const next = /rel="next"; results="true"; cursor="([^"]+)"/.exec(headers.get("link") ?? "");
  return { issues: data.map(issueOf), cursor: next?.[1] ?? null };
}
