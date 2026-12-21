// contentful/get-entries@1: lists entries from Contentful's Content Delivery API (GET .../entries) by content type and
// any search parameter Contentful documents, with paging, order, locale and linked entries and assets (includes).
import { contentful, fail, type Ctx } from "../lib/client.ts";

type Input = {
  contentType?: string;
  query?: Record<string, string | number | boolean>;
  limit?: number;
  skip?: number;
  order?: string;
  locale?: string;
  include?: number;
};

// Set by the node's own inputs (or the connection): a query may not set them again.
const RESERVED = new Set(["access_token", "content_type", "limit", "skip", "order", "locale", "include"]);

export default async function execute(input: Input, ctx: Ctx) {
  const entries = contentful(ctx);
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(input.query ?? {})) {
    if (RESERVED.has(k)) throw fail("invalid_input", `query may not set ${k}: use the node's own input for it`);
    if (v === null || typeof v === "object") throw fail("invalid_input", `query.${k} must be a string, number or boolean`);
    params.set(k, String(v));
  }
  if (input.contentType) params.set("content_type", input.contentType);
  else if (Object.keys(input.query ?? {}).some((k) => k.startsWith("fields."))) throw fail("invalid_input", "a fields.* filter needs contentType");
  params.set("limit", String(input.limit ?? 100));
  if (input.skip) params.set("skip", String(input.skip));
  if (input.order) params.set("order", input.order);
  if (input.locale) params.set("locale", input.locale);
  if (input.include !== undefined) params.set("include", String(input.include));
  return entries(params);
}
