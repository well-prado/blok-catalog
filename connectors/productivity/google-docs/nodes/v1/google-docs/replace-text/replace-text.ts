// google-docs/replace-text@1: Replaces texts all over a document. Repeating it finds nothing left to replace.
import { call, type Ctx } from "../lib/client.ts";

type Input = { documentId: string; replacements: { find: string; replaceWith: string; matchCase?: boolean }[] };
type Output = { replaced: number; counts: number[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const requests = input.replacements.map((x) => ({ replaceAllText: { containsText: { text: x.find, matchCase: x.matchCase ?? true }, replaceText: x.replaceWith } }));
  const { data } = await call(ctx, "POST", `/v1/documents/${encodeURIComponent(input.documentId)}:batchUpdate`, { json: { requests } });
  const counts: number[] = requests.map((_, at) => data.replies?.[at]?.replaceAllText?.occurrencesChanged ?? 0);
  return { replaced: counts.reduce((sum, x) => sum + x, 0), counts };
}
