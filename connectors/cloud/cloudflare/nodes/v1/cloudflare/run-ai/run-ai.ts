// cloudflare/run-ai@1: Runs a Workers AI model: text, embeddings, images, speech.
import { call, type Ctx, accountOf } from "../lib/client.ts";

type Input = { model: string; input: Record<string, unknown> };
type Output = { result: unknown; contentBase64: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, bytes } = await call(ctx, "POST", `/accounts/${encodeURIComponent(accountOf(ctx))}/ai/run/${input.model}`, { json: input.input });
  return data ? { result: data.result ?? null, contentBase64: null } : { result: null, contentBase64: Buffer.from(bytes).toString("base64") };
}
