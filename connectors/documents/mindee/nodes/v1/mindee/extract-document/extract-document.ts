// mindee/extract-document@1: Queues a document for an extraction model.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  modelId: string;
  url?: string;
  contentBase64?: string;
  filename?: string;
  alias?: string;
  rawText?: boolean;
};
type Output = { jobId: string; status: "processing" | "processed" | "failed" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((input.url === undefined) === (input.contentBase64 === undefined)) throw fail("invalid_input", "give either url or contentBase64");
  const form = new FormData();
  form.set("model_id", input.modelId);
  if (input.url !== undefined) form.set("url", input.url);
  else form.set("file", new Blob([Buffer.from(input.contentBase64!, "base64")]), input.filename ?? "document.pdf");
  if (input.alias !== undefined) form.set("alias", input.alias);
  if (input.rawText !== undefined) form.set("raw_text", String(input.rawText));
  const { data } = await call(ctx, "POST", "/v2/products/extraction/enqueue", { body: form });
  return { jobId: data.job.id, status: data.job.status.toLowerCase() };
}
