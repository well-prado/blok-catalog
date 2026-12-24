// harvest/list-time-entries@1: Lists time entries, the newest first, a page at a time.
import { call, type Ctx, entryOf } from "../lib/client.ts";

type Input = { from?: string; to?: string; projectId?: number; userId?: number; limit?: number; page?: number };
type Output = {
  entries: { id: number; date: string; hours: number; project: string; task: string; user: string; notes: string; running: boolean }[];
  total: number;
  more: boolean;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/time_entries", { query: { from: input.from, to: input.to, project_id: input.projectId, user_id: input.userId, per_page: input.limit ?? 100, page: input.page } });
  return { entries: data.time_entries.map(entryOf), total: data.total_entries, more: data.next_page !== null };
}
