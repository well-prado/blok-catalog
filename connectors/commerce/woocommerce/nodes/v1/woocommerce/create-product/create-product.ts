// woocommerce/create-product@1: Creates a simple product. With a sku, WooCommerce refuses a second one with the
// same sku.
// WooCommerce takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  name: string;
  sku?: string;
  price?: string;
  description?: string;
  status?: "draft" | "pending" | "private" | "publish";
  stock?: number;
  imageUrls?: string[];
  categoryIds?: number[];
};
type Output = { status: "created" | "maybe_created"; id?: number; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/wp-json/wc/v3/products", {
    json: {
      name: input.name, sku: input.sku, regular_price: input.price, description: input.description, status: input.status,
      ...(input.stock === undefined ? {} : { manage_stock: true, stock_quantity: input.stock }),
      images: input.imageUrls?.map((src) => ({ src })), categories: input.categoryIds?.map((id) => ({ id })),
    },
    write: true,
  });
  return { status: "created", id: data.id, url: data.permalink };
}
