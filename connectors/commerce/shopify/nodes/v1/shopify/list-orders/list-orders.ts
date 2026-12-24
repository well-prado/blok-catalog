// shopify/list-orders@1: Lists orders, newest first, with a Shopify search query, a page at a time.
import { type Ctx, graphql } from "../lib/client.ts";

type Input = { query?: string; limit?: number; cursor?: string };
type Output = {
  orders: { id: string; name: string; createdAt: string; email: string | null; financialStatus: string | null; fulfillmentStatus: string; total: string; currency: string; items: { title: string; quantity: number; sku: string | null }[] }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { orders } = await graphql(
    ctx,
    `query ($first: Int!, $after: String, $query: String) {
      orders(first: $first, after: $after, query: $query, sortKey: CREATED_AT, reverse: true) {
        nodes {
          id name createdAt email displayFinancialStatus displayFulfillmentStatus
          totalPriceSet { shopMoney { amount currencyCode } }
          lineItems(first: 50) { nodes { title quantity sku } }
        }
        pageInfo { hasNextPage endCursor }
      }
    }`,
    { first: input.limit ?? 20, after: input.cursor, query: input.query },
  );
  return {
    orders: orders.nodes.map((x: any) => ({
      id: x.id, name: x.name, createdAt: x.createdAt, email: x.email ?? null,
      financialStatus: x.displayFinancialStatus ?? null, fulfillmentStatus: x.displayFulfillmentStatus,
      total: x.totalPriceSet.shopMoney.amount, currency: x.totalPriceSet.shopMoney.currencyCode,
      items: x.lineItems.nodes.map((l: any) => ({ title: l.title, quantity: l.quantity, sku: l.sku ?? null })),
    })),
    cursor: orders.pageInfo.hasNextPage ? orders.pageInfo.endCursor : null,
  };
}
