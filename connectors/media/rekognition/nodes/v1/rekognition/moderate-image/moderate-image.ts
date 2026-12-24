// rekognition/moderate-image@1: Finds what makes a picture unfit to publish: nudity, violence, drugs, hate.
import { type Ctx, ask, imageOf } from "../lib/client.ts";

type Input = { contentBase64?: string; s3?: { bucket: string; key: string }; minConfidence?: number };
type Output = { flagged: boolean; labels: { name: string; parent: string | null; confidence: number }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const data = await ask(ctx, "DetectModerationLabels", { Image: imageOf(input), MinConfidence: input.minConfidence });
  const labels = data.ModerationLabels.map((x: any) => ({ name: x.Name, parent: x.ParentName || null, confidence: x.Confidence }));
  return { flagged: labels.length > 0, labels };
}
