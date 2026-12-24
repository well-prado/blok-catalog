// shopify/list-products@1: Lists products with their variants, with a Shopify search query, a page at a time.
import { type Ctx, graphql } from "../lib/client.ts";

type Input = { query?: string; limit?: number; cursor?: string };
type Output = {
  products: { id: string; title: string; handle: string; productStatus: string; inventory: number | null; variants: { id: string; sku: string | null; price: string }[] }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { products } = await graphql(
    ctx,
    `query ($first: Int!, $after: String, $query: String) {
      products(first: $first, after: $after, query: $query) {
        nodes { id title handle status totalInventory variants(first: 50) { nodes { id sku price } } }
        pageInfo { hasNextPage endCursor }
      }
    }`,
    { first: input.limit ?? 20, after: input.cursor, query: input.query },
  );
  return {
    products: products.nodes.map((p: any) => ({
      id: p.id, title: p.title, handle: p.handle, productStatus: p.status, inventory: p.totalInventory ?? null,
      variants: p.variants.nodes.map((v: any) => ({ id: v.id, sku: v.sku ?? null, price: v.price })),
    })),
    cursor: products.pageInfo.hasNextPage ? products.pageInfo.endCursor : null,
  };
}
