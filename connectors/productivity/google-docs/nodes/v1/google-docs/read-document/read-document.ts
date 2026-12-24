// google-docs/read-document@1: Reads a document's title and plain text, table cells separated by tabs.
import { call, type Ctx, textOf, documentUrl } from "../lib/client.ts";

type Input = { documentId: string };
type Output = { title: string; text: string; url: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/v1/documents/${encodeURIComponent(input.documentId)}`);
  return { title: data.title, text: textOf(data.body?.content), url: documentUrl(data.documentId) };
}
