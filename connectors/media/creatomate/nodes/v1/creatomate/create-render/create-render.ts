// creatomate/create-render@1: Starts a video or image from a template, or from a RenderScript of your own;
// get-render answers the file.
// Creatomate takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  templateId?: string;
  modifications?: Record<string, unknown>;
  source?: Record<string, unknown>;
  scale?: number;
  webhookUrl?: string;
  reference?: string;
};
type Output = { status: "started" | "maybe_started"; renderId?: string; problems?: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  if (!input.templateId === !input.source) throw fail("invalid_input", "give templateId or source, one of them");
  const { data } = await call(ctx, "POST", "/renders", {
    json: {
      ...input.source, template_id: input.templateId, modifications: input.modifications, render_scale: input.scale,
      webhook_url: input.webhookUrl, metadata: input.reference,
    },
    write: true,
  });
  return { status: "started", renderId: data.id, problems: [...(data.errors ?? []), ...(data.warnings ?? [])] };
}
