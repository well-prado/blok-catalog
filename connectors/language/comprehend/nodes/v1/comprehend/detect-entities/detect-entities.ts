// comprehend/detect-entities@1: Finds the people, places, organizations, dates and amounts a text names.
import { type Ctx, ask } from "../lib/client.ts";

type Input = {
  text: string;
  language: "en" | "es" | "fr" | "de" | "it" | "pt" | "ar" | "hi" | "ja" | "ko" | "zh" | "zh-TW";
};
type Output = { entities: { type: string; text: string; score: number }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const data = await ask(ctx, "DetectEntities", { Text: input.text, LanguageCode: input.language });
  return { entities: data.Entities.map((x: any) => ({ type: x.Type, text: x.Text, score: x.Score })) };
}
