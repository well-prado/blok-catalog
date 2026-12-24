// openthesaurus/find-synonyms@1: Finds the groups of synonyms a German word is in.
import { call, type Ctx } from "../lib/client.ts";

type Input = { word: string; similar?: boolean };
type Output = { groups: string[][]; similar: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/synonyme/search", { query: { q: input.word, format: "application/json", similar: input.similar || undefined } });
  return { groups: data.synsets.map((g: any) => g.terms.map((t: any) => t.term)), similar: (data.similarterms ?? []).map((t: any) => t.term) };
}
