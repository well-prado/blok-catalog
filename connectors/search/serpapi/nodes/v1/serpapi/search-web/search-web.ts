// serpapi/search-web@1: Searches Google and answers the organic results.
import { call, type Ctx } from "../lib/client.ts";

type Input = { query: string; country?: string; language?: string; location?: string; page?: number };
type Output = {
  results: { position: number; title: string; url: string; snippet: string; source: string }[];
  answer: string | null;
  questions: string[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/search.json", {
    query: { engine: "google", q: input.query, gl: input.country, hl: input.language, location: input.location, start: input.page ? input.page * 10 : undefined },
  });
  return {
    results: (data.organic_results ?? []).map((r: any) => ({ position: r.position, title: r.title ?? "", url: r.link ?? "", snippet: r.snippet ?? "", source: r.source ?? "" })),
    answer: data.answer_box?.answer ?? data.answer_box?.snippet ?? null, questions: (data.related_questions ?? []).map((x: any) => x.question),
  };
}
