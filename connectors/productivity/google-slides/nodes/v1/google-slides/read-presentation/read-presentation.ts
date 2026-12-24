// google-slides/read-presentation@1: Reads a presentation's title and the text of each slide.
import { call, type Ctx } from "../lib/client.ts";

type Input = { presentationId: string };
type Output = { title: string; slides: { id: string; text: string }[]; url: string };

const textOf = (element: any): string => {
  if (element.elementGroup) return element.elementGroup.children.map(textOf).join("");
  return (element.shape?.text?.textElements ?? []).map((t: any) => t.textRun?.content ?? "").join("");
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/v1/presentations/${encodeURIComponent(input.presentationId)}`);
  const slides = (data.slides ?? []).map((x: any) => ({ id: x.objectId, text: (x.pageElements ?? []).map(textOf).join("").trimEnd() }));
  return { title: data.title, slides, url: `https://docs.google.com/presentation/d/${data.presentationId}/edit` };
}
