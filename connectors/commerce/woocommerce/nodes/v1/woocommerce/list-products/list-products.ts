// woocommerce/list-products@1: Finds products by name, SKU, category or stock, a page at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  search?: string;
  sku?: string;
  categoryId?: number;
  stock?: "instock" | "outofstock" | "onbackorder";
  status?: "any" | "draft" | "pending" | "private" | "publish";
  changedAfter?: string;
  page?: number;
  limit?: number;
};
type Output = {
  products: { id: number; name: string; sku: string; type: string; status: string; price: string; regularPrice: string; salePrice: string; stock: number | null; inStock: boolean; url: string; categories: string[]; images: string[] }[];
  total: number;
  pages: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "GET", "/wp-json/wc/v3/products", {
    query: {
      search: input.search, sku: input.sku, category: input.categoryId, stock_status: input.stock, status: input.status, modified_after: input.changedAfter,
      page: input.page ?? 1, per_page: input.limit ?? 20,
    },
  });
  const products = data.map((p: any) => ({
    id: p.id, name: p.name, sku: p.sku ?? "", type: p.type, status: p.status, price: p.price ?? "", regularPrice: p.regular_price ?? "", salePrice: p.sale_price ?? "",
    stock: p.manage_stock ? (p.stock_quantity ?? 0) : null, inStock: p.stock_status !== "outofstock", url: p.permalink,
    categories: (p.categories ?? []).map((c: any) => c.name), images: (p.images ?? []).map((x: any) => x.src),
  }));
  return { products, total: Number(headers.get("x-wp-total") ?? data.length), pages: Number(headers.get("x-wp-totalpages") ?? 1) };
}
