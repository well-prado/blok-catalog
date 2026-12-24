// notion/create-database@1: Creates a database inside a page.
// Notion takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = { parentPageId: string; title: string; properties: Record<string, unknown> };
type Output = { status: "created" | "maybe_created"; id?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/v1/databases", {
    json: {
      parent: { type: "page_id", page_id: input.parentPageId }, title: [{ type: "text", text: { content: input.title } }], properties: input.properties,
    },
    write: true,
  });
  return { status: "created", id: data.id, url: data.url };
}
