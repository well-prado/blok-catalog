// quickchart/render-chart@1: Draws the chart and answers the image.
import { call, type Ctx, chartBody } from "../lib/client.ts";

type Input = {
  chart: unknown;
  width?: number;
  height?: number;
  background?: string;
  format?: "png" | "jpg" | "webp" | "svg" | "pdf";
  version?: "2" | "3" | "4";
};
type Output = { contentBase64: string; contentType: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { bytes, headers } = await call(ctx, "POST", "/chart", { json: { ...chartBody(ctx, input), format: input.format ?? "png" } });
  return { contentBase64: Buffer.from(bytes).toString("base64"), contentType: headers.get("content-type") ?? "image/png" };
}
