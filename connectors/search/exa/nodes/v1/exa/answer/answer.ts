// exa/answer@1: Answers a question from the web, with the pages it used.
import { call, type Ctx } from "../lib/client.ts";

type Input = { question: string; instructions?: string; schema?: Record<string, unknown> };
type Output = { answer: string | Record<string, unknown>; sources: { title: string; url: string }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/answer", { json: { query: input.question, systemPrompt: input.instructions, outputSchema: input.schema } });
  return { answer: data.answer, sources: (data.citations ?? []).map((c: any) => ({ title: c.title ?? "", url: c.url })) };
}
