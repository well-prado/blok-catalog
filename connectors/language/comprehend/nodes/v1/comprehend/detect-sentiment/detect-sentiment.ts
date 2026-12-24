// comprehend/detect-sentiment@1: Says whether a text is positive, negative, neutral or mixed.
import { type Ctx, ask } from "../lib/client.ts";

type Input = {
  text: string;
  language: "en" | "es" | "fr" | "de" | "it" | "pt" | "ar" | "hi" | "ja" | "ko" | "zh" | "zh-TW";
};
type Output = {
  sentiment: "positive" | "negative" | "neutral" | "mixed";
  scores: { positive: number; negative: number; neutral: number; mixed: number };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { Sentiment, SentimentScore: x } = await ask(ctx, "DetectSentiment", { Text: input.text, LanguageCode: input.language });
  return { sentiment: Sentiment.toLowerCase(), scores: { positive: x.Positive, negative: x.Negative, neutral: x.Neutral, mixed: x.Mixed } };
}
