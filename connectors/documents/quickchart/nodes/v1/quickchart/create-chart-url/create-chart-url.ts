// quickchart/create-chart-url@1: Makes a short URL that shows the chart. It is not checked before the URL is
// opened, and the free ones expire.
import { call, type Ctx, chartBody } from "../lib/client.ts";

type Input = {
  chart: unknown;
  width?: number;
  height?: number;
  background?: string;
  format?: "png" | "jpg" | "webp" | "svg" | "pdf";
  version?: "2" | "3" | "4";
};
type Output = { url: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/chart/create", { json: { ...chartBody(ctx, input), format: input.format } });
  return { url: data.url };
}
