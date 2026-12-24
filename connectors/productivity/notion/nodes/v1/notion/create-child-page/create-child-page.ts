// notion/create-child-page@1: Creates a page inside another page. For a row of a database, use create-page.
// Notion takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, textBlocks } from "../lib/client.ts";

type Input = {
  parentPageId: string;
  title: string;
  text?: string;
  blocks?: Record<string, unknown>[];
  emoji?: string;
};
type Output = { status: "created" | "maybe_created"; id?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/v1/pages", {
    json: {
      parent: { page_id: input.parentPageId }, properties: { title: { title: [{ type: "text", text: { content: input.title } }] } },
      icon: input.emoji && { type: "emoji", emoji: input.emoji },
      children: input.text === undefined && input.blocks === undefined ? undefined : textBlocks(input.text, input.blocks),
    },
    write: true,
  });
  return { status: "created", id: data.id, url: data.url };
}
