// strapi/list-documents@1: Lists a content type's documents, a page at a time.
import { call, type Ctx, typePath } from "../lib/client.ts";

type Input = {
  type: string;
  filters?: Record<string, unknown>;
  sort?: string;
  populate?: string;
  draft?: boolean;
  locale?: string;
  limit?: number;
  page?: number;
};
type Output = { documents: unknown[]; total: number };

// {title: {$eq: "x"}} as Strapi's query string: filters[title][$eq]=x.
function flat(at: string, v: unknown): [string, unknown][] {
  if (v === null || typeof v !== "object") return [[at, v]];
  return Object.entries(v).flatMap(([k, x]) => flat(`${at}[${k}]`, x));
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", typePath(input.type), {
    query: {
      ...Object.fromEntries(flat("filters", input.filters ?? {})), sort: input.sort, populate: input.populate, status: input.draft ? "draft" : undefined, locale: input.locale,
      "pagination[page]": input.page ?? 1, "pagination[pageSize]": input.limit ?? 25,
    },
  });
  return { documents: data.data, total: data.meta?.pagination?.total ?? data.data.length };
}
