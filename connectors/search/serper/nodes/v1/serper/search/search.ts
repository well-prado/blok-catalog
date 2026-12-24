// serper/search@1: Searches Google and answers the results, the direct answer and the questions people ask.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  query: string;
  country?: string;
  language?: string;
  location?: string;
  limit?: number;
  page?: number;
  since?: "hour" | "day" | "week" | "month" | "year";
};
type Output = {
  results: { title: string; url: string; snippet: string; position: number; date: string | null }[];
  answer: string | null;
  questions: { question: string; answer: string; url: string | null }[];
  related: string[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/search", {
    json: { q: input.query, gl: input.country, hl: input.language, location: input.location, num: input.limit, page: input.page, tbs: input.since && `qdr:${input.since[0]}` },
  });
  return {
    results: (data.organic ?? []).map((r: any) => ({ title: r.title ?? "", url: r.link, snippet: r.snippet ?? "", position: r.position, date: r.date ?? null })),
    answer: data.answerBox?.answer ?? data.answerBox?.snippet ?? null,
    questions: (data.peopleAlsoAsk ?? []).map((q: any) => ({ question: q.question, answer: q.snippet ?? "", url: q.link ?? null })),
    related: (data.relatedSearches ?? []).map((r: any) => r.query),
  };
}
