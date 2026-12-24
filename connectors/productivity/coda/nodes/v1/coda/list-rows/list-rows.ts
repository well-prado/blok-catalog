// coda/list-rows@1: A page token already holds the first call's filter and options.
import { call, type Ctx, tablePath } from "../lib/client.ts";

type Input = { docId: string; table: string; query?: string; limit?: number; cursor?: string };
type Output = {
  rows: { id: string; name: string; values: unknown; updatedAt: string; url: string }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", tablePath(input), {
    query: input.cursor ? { pageToken: input.cursor, limit: input.limit ?? 100 } : { query: input.query, useColumnNames: true, valueFormat: "simple", limit: input.limit ?? 100 },
  });
  return { rows: data.items.map((r: any) => ({ id: r.id, name: r.name, values: r.values, updatedAt: r.updatedAt, url: r.browserLink })), cursor: data.nextPageToken ?? null };
}
