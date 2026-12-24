// google-translate/translate@1: Translates up to 128 texts at once.
import { call, type Ctx } from "../lib/client.ts";

type Input = { texts: string[]; to: string; from?: string; html?: boolean };
type Output = { translations: { text: string; from: string | null }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/language/translate/v2", { json: { q: input.texts, target: input.to, source: input.from, format: input.html ? "html" : "text" } });
  return { translations: data.data.translations.map((t: any) => ({ text: t.translatedText, from: t.detectedSourceLanguage ?? null })) };
}
