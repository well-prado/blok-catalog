// wolfram-alpha/ask@1: Answers a question with a computed result, as text.
import { call, type Ctx } from "../lib/client.ts";

type Input = { question: string; maxChars?: number; units?: "metric" | "nonmetric"; currency?: string };
type Output = { text: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { bytes } = await call(ctx, "GET", "/llm-api", { query: { input: input.question, maxchars: input.maxChars, units: input.units, currency: input.currency } });
  return { text: new TextDecoder().decode(bytes) };
}
