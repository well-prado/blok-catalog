// openai/describe-image@1: Answers a question about images, or reads what is written in them, as text or as JSON
// of a given shape.
import { post, fail, type Ctx, decodeBase64 } from "../lib/client.ts";

type Input = {
  model: string;
  prompt?: string;
  images: { url?: string; contentBase64?: string; contentType?: string }[];
  detail?: "auto" | "low" | "high";
  maxTokens?: number;
  jsonSchema?: Record<string, unknown>;
};
type Output = {
  text: string;
  json?: unknown;
  finishReason: string;
  usage: { inputTokens: number; outputTokens: number };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const parts = input.images.map((x, at) => {
    if ((x.url === undefined) === (x.contentBase64 === undefined)) throw fail("invalid_input", `images[${at}] needs url or contentBase64, one of them`);
    const url = x.url ?? `data:${x.contentType ?? "image/png"};base64,${decodeBase64(x.contentBase64!, `images[${at}].contentBase64`).toString("base64")}`;
    return { type: "image_url", image_url: { url, detail: input.detail } };
  });
  const res = await post(ctx, "/chat/completions", {
    model: input.model, max_completion_tokens: input.maxTokens,
    messages: [{ role: "user", content: [{ type: "text", text: input.prompt ?? "Describe the image." }, ...parts] }],
    response_format: input.jsonSchema && { type: "json_schema", json_schema: { name: "output", schema: input.jsonSchema, strict: true } },
  }, 300_000);
  const choice = res.choices?.[0] ?? {};
  if (choice.message?.refusal) throw fail("provider_rejected", String(choice.message.refusal));
  const text = String(choice.message?.content ?? "");
  const usage = { inputTokens: res.usage?.prompt_tokens ?? 0, outputTokens: res.usage?.completion_tokens ?? 0 };
  const finishReason = String(choice.finish_reason ?? "unknown");
  if (!input.jsonSchema) return { text, finishReason, usage };
  try {
    return { text, json: JSON.parse(text), finishReason, usage };
  } catch {
    return { text, finishReason, usage }; // cut by maxTokens
  }
}
