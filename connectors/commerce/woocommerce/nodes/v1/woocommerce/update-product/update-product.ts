// woocommerce/update-product@1: Changes a product's price, stock, name or status. Repeating it writes the same
// values again.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  productId: number;
  name?: string;
  price?: string;
  salePrice?: string;
  stock?: number;
  status?: "draft" | "pending" | "private" | "publish";
};
type Output = { id: number; url: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PUT", `/wp-json/wc/v3/products/${input.productId}`, {
    json: {
      name: input.name, regular_price: input.price, sale_price: input.salePrice, status: input.status,
      ...(input.stock === undefined ? {} : { manage_stock: true, stock_quantity: input.stock }),
    },
  });
  return { id: data.id, url: data.permalink };
}
