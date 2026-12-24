// odoo/create-records@1: Creates records of a model.
// Odoo takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { type Ctx, method } from "../lib/client.ts";

type Input = { model: string; records: Record<string, unknown>[] };
type Output = { status: "created" | "maybe_created"; ids?: number[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  return { status: "created", ids: await method(ctx, input.model, "create", { vals_list: input.records }, true) };
}
