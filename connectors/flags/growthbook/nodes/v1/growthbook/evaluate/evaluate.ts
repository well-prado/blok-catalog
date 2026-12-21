// growthbook/evaluate@1: evaluates one GrowthBook feature for the given attributes, server-side, from the SDK
// connection's features (fetched and kept 60 s). Unknown feature or a rule this node cannot evaluate: the caller's
// default, with source unknownFeature or unsupported. What is supported is in ../lib/evaluate.ts and the README.
import { features, fail, type Ctx } from "../lib/client.ts";
import { evaluate } from "../lib/evaluate.ts";

type Input = { feature: string; attributes?: Record<string, unknown>; default?: unknown };

export default async function execute(input: Input, ctx: Ctx) {
  const key = String(input.feature ?? "").trim();
  if (!key) throw fail("invalid_input", "feature must be a feature key");
  const attrs = input.attributes ?? {};
  if (typeof attrs !== "object" || Array.isArray(attrs)) throw fail("invalid_input", "attributes must be an object");
  const all = await features(ctx);
  return { feature: key, ...evaluate(all, key, attrs, input.default) };
}
