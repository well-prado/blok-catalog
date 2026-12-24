// jina/read-page@1: Reads a public web page or PDF as Markdown.
import { call, type Ctx } from "../lib/client.ts";

type Input = { url: string; selector?: string; waitFor?: string; maxTokens?: number; fresh?: boolean };
type Output = { url: string; title: string; description: string; content: string; tokens: number };

const page = (p: any) => ({
  url: p.url ?? "", title: p.title ?? "", description: p.description ?? "", content: p.content ?? "", tokens: p.usage?.tokens ?? 0,
});

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/", {
    json: { url: input.url },
    headers: {
      ...(input.selector ? { "x-target-selector": input.selector } : {}), ...(input.waitFor ? { "x-wait-for-selector": input.waitFor } : {}),
      ...(input.maxTokens ? { "x-max-tokens": String(input.maxTokens) } : {}), ...(input.fresh ? { "x-no-cache": "true" } : {}),
    },
  });
  return page(data.data);
}
