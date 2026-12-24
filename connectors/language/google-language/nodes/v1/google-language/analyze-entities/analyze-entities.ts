// google-language/analyze-entities@1: Finds the people, places, companies, dates and other names in a text.
import { call, type Ctx, documentOf } from "../lib/client.ts";

type Input = { text: string; language?: string };
type Output = {
  entities: { name: string; type: string; mentions: number; wikipediaUrl: string | null }[];
  language: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/v2/documents:analyzeEntities", { json: { document: documentOf(input), encodingType: "UTF16" } });
  return {
    entities: (data.entities ?? []).map((x: any) => ({ name: x.name, type: x.type, mentions: x.mentions?.length ?? 0, wikipediaUrl: x.metadata?.wikipedia_url ?? null })),
    language: data.languageCode,
  };
}
