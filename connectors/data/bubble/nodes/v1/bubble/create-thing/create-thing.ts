// bubble/create-thing@1: Creates a thing.
// Bubble takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, typePath } from "../lib/client.ts";

type Input = { type: string; fields: Record<string, unknown> };
type Output = { status: "created" | "maybe_created"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", typePath(input.type), { json: input.fields, write: true });
  return { status: "created", id: data.id };
}
