// directus/create-item@1: Creates an item.
// Directus takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, itemsOf } from "../lib/client.ts";

type Input = { collection: string; data: Record<string, unknown> };
type Output = { status: "created" | "maybe_created"; item?: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", itemsOf(input.collection), { json: input.data, write: true });
  return { status: "created", item: data?.data ?? null };
}
