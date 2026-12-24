// google-docs/fill-template@1: Replaces {{name}} fields all over a document with their values. Repeating it finds
// nothing left to replace.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { documentId: string; values: Record<string, unknown> };
type Output = { replaced: number; missing: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const fields = Object.entries(input.values);
  if (!fields.length) throw fail("invalid_input", "values is empty");
  const requests = fields.map(([name, value]) => ({
    replaceAllText: { containsText: { text: `{{${name}}}`, matchCase: true }, replaceText: String(value ?? "") },
  }));
  const { data } = await call(ctx, "POST", `/v1/documents/${encodeURIComponent(input.documentId)}:batchUpdate`, { json: { requests } });
  const counts: number[] = fields.map((_, i) => data.replies?.[i]?.replaceAllText?.occurrencesChanged ?? 0);
  return { replaced: counts.reduce((sum, c) => sum + c, 0), missing: fields.filter((_, i) => !counts[i]).map(([name]) => name) };
}
