// google-translate/detect@1: Detects each text's language.
import { call, type Ctx } from "../lib/client.ts";

type Input = { texts: string[] };
type Output = { languages: string[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/language/translate/v2/detect", { json: { q: input.texts } });
  return { languages: data.data.detections.map((d: any) => d[0]?.language ?? "und") };
}
