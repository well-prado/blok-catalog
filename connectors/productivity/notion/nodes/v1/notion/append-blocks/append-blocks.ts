// notion/append-blocks@1: Adds content to the end of a page or block.
// Notion takes no idempotency key, so a step that has started before does nothing and answers maybe_appended.
import { call, type Ctx, textBlocks } from "../lib/client.ts";

type Input = { blockId: string; text?: string; blocks?: Record<string, unknown>[]; after?: string };
type Output = { status: "appended" | "maybe_appended"; blockIds?: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_appended" };
  const children = textBlocks(input.text, input.blocks);
  const { data } = await call(ctx, "PATCH", `/v1/blocks/${encodeURIComponent(input.blockId)}/children`, { json: { children, after: input.after }, write: true });
  return { status: "appended", blockIds: data.results.map((x: any) => x.id) };
}
