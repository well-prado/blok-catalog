// bubble/update-thing@1: Changes some fields of a thing.
import { call, type Ctx, typePath } from "../lib/client.ts";

type Input = { type: string; id: string; fields: Record<string, unknown> };
type Output = { updated: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "PATCH", `${typePath(input.type)}/${encodeURIComponent(input.id)}`, { json: input.fields });
  return { updated: true };
}
