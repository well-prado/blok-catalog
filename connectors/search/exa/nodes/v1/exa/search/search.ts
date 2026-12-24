// exa/search@1: Finds pages about a question, and reads them if asked.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  query: string;
  limit?: number;
  includeDomains?: string[];
  excludeDomains?: string[];
  publishedAfter?: string;
  publishedBefore?: string;
  text?: boolean;
  maxCharacters?: number;
  highlights?: boolean;
  summary?: string;
};
type Output = {
  results: { title: string; url: string; publishedAt: string | null; author: string | null; text?: string; highlights?: string[]; summary?: string }[];
};

const pageOf = (r: any) => ({
  title: r.title ?? "", url: r.url, publishedAt: r.publishedDate ?? null, author: r.author || null,
  ...(r.text === undefined ? {} : { text: r.text }), ...(r.highlights ? { highlights: r.highlights } : {}), ...(r.summary === undefined ? {} : { summary: r.summary }),
});
const contentsOf = (x: { text?: boolean; maxCharacters?: number; highlights?: boolean; summary?: string }) => ({
  text: x.text ? (x.maxCharacters ? { maxCharacters: x.maxCharacters } : true) : undefined,
  highlights: x.highlights || undefined,
  summary: x.summary === undefined ? undefined : { query: x.summary },
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/search", {
    json: {
      query: input.query, numResults: input.limit ?? 10, includeDomains: input.includeDomains, excludeDomains: input.excludeDomains,
      startPublishedDate: input.publishedAfter, endPublishedDate: input.publishedBefore, contents: contentsOf(input),
    },
  });
  return { results: data.results.map(pageOf) };
}
