// odoo/update-records@1: Writes the same values on records by id. Repeating it writes them again.
import { type Ctx, method } from "../lib/client.ts";

type Input = { model: string; ids: number[]; values: Record<string, unknown> };
type Output = { ids: number[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await method(ctx, input.model, "write", { ids: input.ids, vals: input.values });
  return { ids: input.ids };
}
