// woocommerce/delete-product@1: Puts a product in the trash, or erases it for good.
import { call, type Ctx } from "../lib/client.ts";

type Input = { productId: number; forever?: boolean };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  try {
    await call(ctx, "DELETE", `/wp-json/wc/v3/products/${input.productId}`, { query: { force: input.forever ?? false } });
    return { deleted: true };
  } catch (e: any) {
    if (e?.code === "not_found") return { deleted: false };
    throw e;
  }
}
