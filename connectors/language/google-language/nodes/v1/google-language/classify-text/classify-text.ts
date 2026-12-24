// google-language/classify-text@1: Says what a text is about, in Google's categories.
import { call, type Ctx, documentOf } from "../lib/client.ts";

type Input = { text: string; language?: string };
type Output = { categories: { name: string; confidence: number }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/v2/documents:classifyText", { json: { document: documentOf(input) } });
  return { categories: (data.categories ?? []).map((x: any) => ({ name: x.name, confidence: x.confidence })) };
}
