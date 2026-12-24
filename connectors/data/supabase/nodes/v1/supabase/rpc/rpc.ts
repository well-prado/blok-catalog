// supabase/rpc@1: Calls a Postgres function.
// Supabase takes no idempotency key, so a step that has started before does nothing and answers maybe_called.
import { call, type Ctx } from "../lib/client.ts";

type Input = { function: string; args?: Record<string, unknown>; repeatable?: boolean };
type Output = { status: "called" | "maybe_called"; result?: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!input.repeatable && (ctx.stepStarts ?? 1) > 1) return { status: "maybe_called" };
  const { data } = await call(ctx, "POST", `/rest/v1/rpc/${encodeURIComponent(input.function)}`, { json: input.args ?? {}, write: true });
  return { status: "called", result: data };
}
