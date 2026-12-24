// wikipedia/search-articles@1: Finds articles by words.
import { type Ctx, ask } from "../lib/client.ts";

type Input = { query: string; language?: string; limit?: number };
type Output = { articles: { title: string; snippet: string; words: number }[]; total: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { search, searchinfo } = await ask(ctx, input.language, { list: "search", srsearch: input.query, srlimit: input.limit ?? 10 });
  const plain = (html: string) =>
    html.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  return { articles: search.map((x: any) => ({ title: x.title, snippet: plain(x.snippet), words: x.wordcount })), total: searchinfo?.totalhits ?? search.length };
}
