// gong/list-calls@1: Lists the calls of a period, a page at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = { from: string; to: string; workspaceId?: string; cursor?: string };
type Output = {
  calls: { id: string; title: string | null; url: string; startedAt: string; seconds: number; direction: string | null; hostUserId: string | null }[];
  total: number;
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/v2/calls", {
    query: { fromDateTime: input.from, toDateTime: input.to, workspaceId: input.workspaceId, cursor: input.cursor },
  }).catch((e) => {
    if (e.code === "not_found" && /no calls found/i.test(e.message)) return { data: { calls: [] } as any }; // a period without calls is a 404
    throw e;
  });
  return {
    calls: data.calls.map((c: any) => ({
      id: c.id, title: c.title ?? null, url: c.url, startedAt: c.started, seconds: c.duration, direction: c.direction ?? null, hostUserId: c.primaryUserId ?? null,
    })),
    total: data.records?.totalRecords ?? 0, cursor: data.records?.cursor ?? null,
  };
}
