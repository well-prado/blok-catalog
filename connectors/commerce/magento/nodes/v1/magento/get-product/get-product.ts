// magento/get-product@1: Reads a product by its SKU.
import { call, type Ctx } from "../lib/client.ts";

type Input = { sku: string };
type Output = {
  id: string;
  sku: string;
  name: string;
  price: number | null;
  enabled: boolean;
  type: string;
  attributes: unknown;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/products/${encodeURIComponent(input.sku)}`);
  return {
    id: String(data.id), sku: data.sku, name: data.name, price: data.price ?? null, enabled: data.status === 1, type: data.type_id,
    attributes: Object.fromEntries((data.custom_attributes ?? []).map((x: any) => [x.attribute_code, x.value])),
  };
}
