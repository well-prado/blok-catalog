// strapi/update-document@1: Changes some fields of a document.
import { call, type Ctx, typePath } from "../lib/client.ts";

type Input = { type: string; documentId: string; data: Record<string, unknown>; draft?: boolean; locale?: string };
type Output = { document: unknown };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PUT", `${typePath(input.type)}/${encodeURIComponent(input.documentId)}`, {
    query: { status: input.draft ? "draft" : undefined, locale: input.locale }, json: { data: input.data },
  });
  return { document: data.data };
}
