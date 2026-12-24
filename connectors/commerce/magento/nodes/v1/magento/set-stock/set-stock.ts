// magento/set-stock@1: Says how many of a product a source has.
import { call, type Ctx } from "../lib/client.ts";

type Input = { sku: string; quantity: number; source?: string; inStock?: boolean };
type Output = { updated: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "POST", "/inventory/source-items", {
    json: { sourceItems: [{ sku: input.sku, source_code: input.source ?? "default", quantity: input.quantity, status: (input.inStock ?? input.quantity > 0) ? 1 : 0 }] },
  });
  return { updated: true };
}
