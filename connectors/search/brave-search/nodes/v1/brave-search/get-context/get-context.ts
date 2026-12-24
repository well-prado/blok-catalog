// brave-search/get-context@1: Gives a model the passages of the web about a question, within a number of tokens.
import { call, type Ctx } from "../lib/client.ts";

type Input = { query: string; maxTokens?: number; maxPages?: number; country?: string; language?: string };
type Output = { pages: { url: string; title: string; passages: string[] }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/llm/context", {
    query: { q: input.query, maximum_number_of_tokens: input.maxTokens, maximum_number_of_urls: input.maxPages, country: input.country, search_lang: input.language },
  });
  return { pages: (data.grounding?.generic ?? []).map((p: any) => ({ url: p.url ?? "", title: p.title ?? "", passages: p.snippets ?? [] })) };
}
