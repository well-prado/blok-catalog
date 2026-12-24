// notion/get-blocks@1: Reads the content of a page or block, one level deep, as plain text and as Notion's blocks.
import { call, type Ctx, plain } from "../lib/client.ts";

type Input = { blockId: string; pageSize?: number; startCursor?: string };
type Output = {
  text: string;
  blocks: { id: string; type: string; text: string; hasChildren: boolean; block: unknown }[];
  nextCursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/v1/blocks/${encodeURIComponent(input.blockId)}/children`, {
    query: { page_size: input.pageSize, start_cursor: input.startCursor },
  });
  const blocks = data.results.map((x: any) => {
    const body = x[x.type] ?? {};
    const text = body.cells ? body.cells.map(plain).join(" | ") : plain(body.rich_text) || body.title || body.url || "";
    return { id: x.id, type: x.type, text, hasChildren: Boolean(x.has_children), block: x };
  });
  return { text: blocks.map((x: { text: string }) => x.text).filter(Boolean).join("\n"), blocks, nextCursor: data.next_cursor ?? null };
}
