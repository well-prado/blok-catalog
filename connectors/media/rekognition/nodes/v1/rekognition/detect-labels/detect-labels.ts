// rekognition/detect-labels@1: Says what a picture shows.
import { type Ctx, ask, imageOf } from "../lib/client.ts";

type Input = {
  contentBase64?: string;
  s3?: { bucket: string; key: string };
  maxLabels?: number;
  minConfidence?: number;
};
type Output = { labels: { name: string; confidence: number; parents: string[] }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const data = await ask(ctx, "DetectLabels", { Image: imageOf(input), MaxLabels: input.maxLabels ?? 20, MinConfidence: input.minConfidence });
  return { labels: data.Labels.map((x: any) => ({ name: x.Name, confidence: x.Confidence, parents: (x.Parents ?? []).map((p: any) => p.Name) })) };
}
