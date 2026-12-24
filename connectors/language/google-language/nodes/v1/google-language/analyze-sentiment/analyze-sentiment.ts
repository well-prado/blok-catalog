// google-language/analyze-sentiment@1: Says how positive or negative a text is, as a whole and by sentence.
import { call, type Ctx, documentOf } from "../lib/client.ts";

type Input = { text: string; language?: string };
type Output = { score: number; magnitude: number; language: string; sentences: { text: string; score: number }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/v2/documents:analyzeSentiment", { json: { document: documentOf(input), encodingType: "UTF16" } });
  const { score = 0, magnitude = 0 } = data.documentSentiment ?? {};
  return { score, magnitude, language: data.languageCode, sentences: (data.sentences ?? []).map((x: any) => ({ text: x.text.content, score: x.sentiment?.score ?? 0 })) };
}
