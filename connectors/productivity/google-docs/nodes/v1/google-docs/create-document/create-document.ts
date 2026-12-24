// google-docs/create-document@1: Creates a document, with text if given, in the user's My Drive.
// the Google Docs API takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, documentUrl } from "../lib/client.ts";

type Input = { title: string; text?: string };
type Output = { status: "created" | "maybe_created"; id?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/v1/documents", { json: { title: input.title }, write: true });
  if (input.text) {
    const requests = [{ insertText: { text: input.text, endOfSegmentLocation: {} } }];
    await call(ctx, "POST", `/v1/documents/${data.documentId}:batchUpdate`, { json: { requests }, write: true });
  }
  return { status: "created", id: data.documentId, url: documentUrl(data.documentId) };
}
