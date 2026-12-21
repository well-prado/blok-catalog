// launchdarkly/evaluate@1: evaluates one LaunchDarkly flag for one context, server-side, from the environment's flags
// (the SDK polling endpoint, kept 30 s). What is supported is in ../lib/evaluate.ts and the README; anything else
// answers the caller's default with reason ERROR / UNSUPPORTED.
import { fail, flags, type Ctx } from "../lib/client.ts";
import { evaluate, type Context } from "../lib/evaluate.ts";

type Input = { flag: string; context: Context; default?: unknown };

export default async function execute(input: Input, ctx: Ctx) {
  const key = String(input.flag ?? "").trim();
  if (!key) throw fail("invalid_input", "flag must be a flag key");
  const context = input.context;
  if (!context || typeof context !== "object" || typeof context.key !== "string" || !context.key)
    throw fail("invalid_input", "context must be an object with a non-empty key");
  const all = await flags(ctx);
  const result = evaluate(all, key, context, input.default ?? null);
  return { flag: key, ...result };
}
