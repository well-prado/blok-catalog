// google-docs/append-text@1: Adds plain text at the end of a document.
// the Google Docs API takes no idempotency key, so a step that has started before does nothing and answers maybe_appended.
import { call, type Ctx } from "../lib/client.ts";

type Input = { documentId: string; text: string };
type Output = { status: "appended" | "maybe_appended" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_appended" };
  const requests = [{ insertText: { text: input.text, endOfSegmentLocation: {} } }];
  await call(ctx, "POST", `/v1/documents/${encodeURIComponent(input.documentId)}:batchUpdate`, { json: { requests }, write: true });
  return { status: "appended" };
}
