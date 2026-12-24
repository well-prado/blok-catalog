// magento/update-product@1: Changes a product's price, name or whether it is on sale.
import { call, type Ctx } from "../lib/client.ts";

type Input = { sku: string; price?: number; name?: string; enabled?: boolean; attributes?: Record<string, unknown> };
type Output = { sku: string; price: number | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PUT", `/products/${encodeURIComponent(input.sku)}`, {
    json: {
      product: {
        price: input.price, name: input.name, status: input.enabled === undefined ? undefined : input.enabled ? 1 : 2,
        custom_attributes: input.attributes && Object.entries(input.attributes).map(([attribute_code, value]) => ({ attribute_code, value })),
      },
    },
  });
  return { sku: data.sku, price: data.price ?? null };
}
