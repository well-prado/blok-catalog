// strapi/create-document@1: Creates a document, published unless it says draft.
// Strapi takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, typePath } from "../lib/client.ts";

type Input = { type: string; data: Record<string, unknown>; draft?: boolean; locale?: string };
type Output = { status: "created" | "maybe_created"; document?: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", typePath(input.type), { query: { status: input.draft ? "draft" : undefined, locale: input.locale }, json: { data: input.data }, write: true });
  return { status: "created", document: data.data };
}
