// rekognition/compare-faces@1: Compares the largest face of one picture with the faces of another.
import { type Ctx, ask, imageOf } from "../lib/client.ts";

type Input = {
  source: { contentBase64?: string; s3?: { bucket: string; key: string } };
  target: { contentBase64?: string; s3?: { bucket: string; key: string } };
  minSimilarity?: number;
};
type Output = { matches: number[]; otherFaces: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const data = await ask(ctx, "CompareFaces", { SourceImage: imageOf(input.source), TargetImage: imageOf(input.target), SimilarityThreshold: input.minSimilarity });
  return { matches: data.FaceMatches.map((x: any) => x.Similarity), otherFaces: data.UnmatchedFaces?.length ?? 0 };
}
