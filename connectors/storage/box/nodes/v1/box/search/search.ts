// box/search@1: Searches files and folders by name and content.
import { call, type Ctx, itemOf, FIELDS } from "../lib/client.ts";

type Input = { query: string; extensions?: string[]; folderId?: string; limit?: number; offset?: number };
type Output = {
  items: { id: string; name: string; folder: boolean; bytes: number | null; modifiedAt: string | null }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/2.0/search", {
    query: { query: input.query, file_extensions: input.extensions?.join(","), ancestor_folder_ids: input.folderId, limit: input.limit ?? 30, offset: input.offset, fields: FIELDS },
  });
  return { items: data.entries.map(itemOf), total: data.total_count };
}
