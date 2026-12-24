// perplexity/ask@1: Answers a question from a web search, with the pages it found.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  question: string;
  instructions?: string;
  effort?: "fast" | "low" | "medium" | "high";
  model?: string;
  maxTokens?: number;
  domains?: string[];
  recency?: "hour" | "day" | "week" | "month" | "year";
  schema?: Record<string, unknown>;
};
type Output = {
  text: string;
  json?: unknown;
  complete: boolean;
  sources: { title: string; url: string; snippet: string; publishedOn: string | null }[];
  model: string;
  usage: { input: number; output: number };
};

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return null; // cut by maxTokens: complete says so
  }
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (input.model && input.effort) throw fail("invalid_input", "give model or effort, not both");
  const filters = { search_domain_filter: input.domains, search_recency_filter: input.recency };
  const { data } = await call(ctx, "POST", "/v1/agent", {
    json: {
      input: input.question, instructions: input.instructions, model: input.model, effort: input.model ? undefined : (input.effort ?? "fast"),
      max_output_tokens: input.maxTokens, tools: [{ type: "web_search", filters: input.domains || input.recency ? filters : undefined }],
      response_format: input.schema && { type: "json_schema", json_schema: { name: "answer", schema: input.schema } },
    },
  });
  if (data.status === "failed") throw fail("provider_rejected", String(data.error?.message ?? "the run failed"));
  const items: any[] = data.output ?? [];
  const text = items.filter((x) => x.type === "message").flatMap((x) => x.content ?? []).map((c: any) => c.text ?? "").join("");
  const found = items.filter((x) => x.type === "search_results").flatMap((x) => x.results ?? []);
  const sources = [...new Map(found.map((r: any) => [r.url, { title: r.title ?? "", url: r.url, snippet: r.snippet ?? "", publishedOn: r.date ?? null }])).values()];
  const usage = { input: data.usage?.input_tokens ?? 0, output: data.usage?.output_tokens ?? 0 };
  return { text, ...(input.schema ? { json: parsed(text) } : {}), complete: data.status === "completed", sources, model: data.model ?? "", usage };
}
