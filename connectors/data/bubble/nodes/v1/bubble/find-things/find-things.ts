// bubble/find-things@1: Finds things of a type, a page at a time.
import { call, type Ctx, typePath } from "../lib/client.ts";

type Input = {
  type: string;
  constraints?: { field: string; condition: "equals" | "not equal" | "is_empty" | "is_not_empty" | "text contains" | "not text contains" | "greater than" | "less than" | "in" | "not in" | "contains" | "not contains" | "empty" | "not empty"; value?: unknown }[];
  sortBy?: string;
  descending?: boolean;
  limit?: number;
  offset?: number;
};
type Output = { things: unknown[]; remaining: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", typePath(input.type), {
    query: {
      constraints: input.constraints && JSON.stringify(input.constraints.map((c) => ({ key: c.field, constraint_type: c.condition, value: c.value }))), sort_field: input.sortBy,
      descending: input.descending, limit: input.limit ?? 100, cursor: input.offset,
    },
  });
  return { things: data.response.results, remaining: data.response.remaining ?? 0 };
}
