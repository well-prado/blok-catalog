// box/list-folder@1: Lists what a folder holds, a page at a time.
import { call, type Ctx, itemOf, FIELDS } from "../lib/client.ts";

type Input = { folderId: string; limit?: number; marker?: string };
type Output = {
  items: { id: string; name: string; folder: boolean; bytes: number | null; modifiedAt: string | null }[];
  next: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/2.0/folders/${encodeURIComponent(input.folderId)}/items`, { query: { usemarker: true, limit: input.limit ?? 100, marker: input.marker, fields: FIELDS } });
  return { items: data.entries.map(itemOf), next: data.next_marker || null };
}
