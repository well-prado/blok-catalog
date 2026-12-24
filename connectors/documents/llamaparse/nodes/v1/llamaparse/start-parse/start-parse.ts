// llamaparse/start-parse@1: Starts turning a document into Markdown and text; get-parse answers it.
// LlamaParse takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, fail, type Ctx, webhooks } from "../lib/client.ts";

type Input = {
  fileId?: string;
  url?: string;
  tier?: "fast" | "cost_effective" | "agentic" | "agentic_plus";
  version?: string;
  pages?: string;
  prompt?: string;
  languages?: string[];
  webhookUrl?: string;
};
type Output = { status: "started" | "maybe_started"; jobId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  if (Boolean(input.fileId) === Boolean(input.url)) throw fail("invalid_input", "give either fileId or url");
  const { data } = await call(ctx, "POST", "/api/v2/parse", {
    json: {
      file_id: input.fileId, source_url: input.url, tier: input.tier ?? "cost_effective", version: input.version ?? "latest",
      page_ranges: input.pages ? { target_pages: input.pages } : undefined, agentic_options: input.prompt ? { custom_prompt: input.prompt } : undefined,
      processing_options: input.languages ? { ocr_parameters: { languages: input.languages } } : undefined, webhook_configurations: webhooks(ctx, input.webhookUrl, "parse"),
    },
    write: true,
  });
  return { status: "started", jobId: data.id };
}
