// llamaparse/start-extract@1: Starts pulling the fields of a JSON schema out of a document; get-extract answers
// them.
// LlamaParse takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, type Ctx, webhooks } from "../lib/client.ts";

type Input = {
  from: string;
  schema: Record<string, unknown>;
  tier?: "turbo" | "cost_effective" | "agentic" | "agentic_plus";
  prompt?: string;
  pages?: string;
  webhookUrl?: string;
};
type Output = { status: "started" | "maybe_started"; jobId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  const { data } = await call(ctx, "POST", "/api/v2/extract", {
    json: {
      file_input: input.from, configuration: { data_schema: input.schema, tier: input.tier, system_prompt: input.prompt, target_pages: input.pages },
      webhook_configurations: webhooks(ctx, input.webhookUrl, "extract"),
    },
    write: true,
  });
  return { status: "started", jobId: data.id };
}
