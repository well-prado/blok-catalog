// google-slides/fill-template@1: Replaces {{name}} fields all over a presentation with text, and shapes holding
// {{name}} with images. Repeating it finds nothing left to replace.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { presentationId: string; values?: Record<string, unknown>; images?: Record<string, unknown> };
type Output = { replaced: number; missing: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const containsText = (name: string) => ({ text: `{{${name}}}`, matchCase: true });
  const texts = Object.entries(input.values ?? {});
  const images = Object.entries(input.images ?? {});
  const names = [...texts, ...images].map(([name]) => name);
  if (!names.length) throw fail("invalid_input", "give values or images");
  const requests = [
    ...texts.map(([name, value]) => ({ replaceAllText: { containsText: containsText(name), replaceText: String(value ?? "") } })),
    ...images.map(([name, url]) => ({ replaceAllShapesWithImage: { containsText: containsText(name), imageUrl: String(url), imageReplaceMethod: "CENTER_INSIDE" } })),
  ];
  const { data } = await call(ctx, "POST", `/v1/presentations/${encodeURIComponent(input.presentationId)}:batchUpdate`, { json: { requests } });
  const count = (reply: any): number => (reply?.replaceAllText ?? reply?.replaceAllShapesWithImage)?.occurrencesChanged ?? 0;
  const counts = names.map((_, i) => count(data.replies?.[i]));
  return { replaced: counts.reduce((sum, c) => sum + c, 0), missing: names.filter((_, i) => !counts[i]) };
}
