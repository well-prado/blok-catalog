// textract/read-text@1: Reads a page's text, line by line.
import { type Ctx, ask, documentOf } from "../lib/client.ts";

type Input = { contentBase64?: string; s3?: { bucket: string; key: string } };
type Output = { text: string; lines: { text: string; confidence: number }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const data = await ask(ctx, "DetectDocumentText", { Document: documentOf(input) });
  const lines = data.Blocks.filter((x: any) => x.BlockType === "LINE").map((x: any) => ({ text: x.Text, confidence: x.Confidence }));
  return { text: lines.map((x: any) => x.text).join("\n"), lines };
}
