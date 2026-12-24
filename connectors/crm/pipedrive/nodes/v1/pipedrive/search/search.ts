// pipedrive/search@1: Finds deals, people, organizations, products or leads by any of their text.
import { list, type Ctx } from "../lib/pipedrive.ts";

type Input = {
  term: string;
  types?: ("deal" | "person" | "organization" | "product" | "lead" | "file" | "project")[];
  fields?: string[];
  exact?: boolean;
  limit?: number;
  cursor?: string;
};
type Output = {
  items: { id: unknown; type: string; name: string; score: number; item: unknown }[];
  cursor: string | null;
};

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "not_found", "conflict", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, cursor } = await list(ctx, "/api/v2/itemSearch", ERRORS, {
    term: input.term, item_types: input.types?.join(","), fields: input.fields?.join(","), exact_match: input.exact, limit: input.limit ?? 50, cursor: input.cursor,
  });
  const items = data.items.map(({ item, result_score }: any) => ({ id: item.id, type: item.type, name: item.title ?? item.name ?? "", score: result_score ?? 0, item }));
  return { items, cursor };
}
