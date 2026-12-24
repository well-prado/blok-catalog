// google-docs/insert-image@1: Puts an image, by public URL, at the end of a document.
// Google Docs takes no idempotency key, so a step that has started before does nothing and answers maybe_inserted.
import { call, type Ctx } from "../lib/client.ts";

type Input = { documentId: string; url: string; widthPoints?: number };
type Output = { status: "inserted" | "maybe_inserted" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_inserted" };
  const objectSize = input.widthPoints ? { width: { magnitude: input.widthPoints, unit: "PT" } } : undefined;
  await call(ctx, "POST", `/v1/documents/${encodeURIComponent(input.documentId)}:batchUpdate`, {
    json: { requests: [{ insertInlineImage: { uri: input.url, endOfSegmentLocation: {}, objectSize } }] }, write: true,
  });
  return { status: "inserted" };
}
