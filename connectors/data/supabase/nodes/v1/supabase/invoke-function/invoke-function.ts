// supabase/invoke-function@1: Calls an Edge Function with a JSON body.
// Supabase takes no idempotency key, so a step that has started before does nothing and answers maybe_called.
import { call, type Ctx } from "../lib/client.ts";

type Input = { function: string; body?: Record<string, unknown>; repeatable?: boolean };
type Output = { status: "called" | "maybe_called"; result?: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.repeatable && (ctx.stepStarts ?? 1) > 1) return { status: "maybe_called" };
  const { data, bytes } = await call(ctx, "POST", `/functions/v1/${encodeURIComponent(input.function)}`, { json: input.body ?? {}, write: true });
  return { status: "called", result: data ?? new TextDecoder().decode(bytes) };
}
