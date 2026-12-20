// azure-openai/embed@1: embeddings from an Azure OpenAI deployment (llm/embed@1), one vector per text in input order.
import { azure, type AzureConn } from "../lib/azure";
import { postJson } from "../lib/openai-chat";

type Input = { model: string; inputs: string[]; dimensions?: number; deployment?: string; apiVersion?: string; timeoutMs?: number };
type Ctx = { connections?: { "azure-openai"?: AzureConn } };
type Output = { vectors: number[][]; usage: { input: number } };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { url, headers, secret } = azure(ctx, input.deployment ?? input.model, "embeddings", input.apiVersion);
  const res = await postJson(url, headers, { input: input.inputs, dimensions: input.dimensions }, {
    service: "Azure OpenAI",
    secret,
    timeoutMs: input.timeoutMs ?? 60_000,
  });
  const data = [...(Array.isArray(res.data) ? res.data : [])].sort((a: any, b: any) => (a?.index ?? 0) - (b?.index ?? 0));
  return { vectors: data.map((d: any) => d.embedding), usage: { input: res.usage?.prompt_tokens ?? 0 } };
}
