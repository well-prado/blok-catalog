// clockify/list-entries@1: Lists a user's time entries.
import { call, type Ctx, workspace, entryOf } from "../lib/client.ts";

type Input = { userId: string; from?: string; to?: string; projectId?: string; page?: number; limit?: number };
type Output = {
  entries: { id: string; description: string; projectId: string | null; userId: string; billable: boolean; start: string; end: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `${workspace(ctx)}/user/${encodeURIComponent(input.userId)}/time-entries`, {
    query: { start: input.from, end: input.to, project: input.projectId, page: input.page, "page-size": input.limit ?? 50 },
  });
  return { entries: data.map(entryOf) };
}
