// bubble/run-workflow@1: Runs a backend workflow of the app.
// Bubble takes no idempotency key, so a step that has started before does nothing and answers maybe_done.
import { call, type Ctx } from "../lib/client.ts";

type Input = { workflow: string; parameters?: Record<string, unknown> };
type Output = { status: "done" | "maybe_done"; response?: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_done" };
  const { data } = await call(ctx, "POST", `/wf/${encodeURIComponent(input.workflow)}`, { json: input.parameters ?? {}, write: true });
  return { status: "done", response: data?.response ?? null };
}
