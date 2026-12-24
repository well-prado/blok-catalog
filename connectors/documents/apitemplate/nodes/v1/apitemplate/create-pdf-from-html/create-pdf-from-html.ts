// apitemplate/create-pdf-from-html@1: Makes a PDF from HTML; {{name}} in it takes its value from data.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  html: string;
  css?: string;
  data?: Record<string, unknown>;
  paperSize?: "A4" | "A3" | "A5" | "Letter" | "Legal";
  landscape?: boolean;
};
type Output = { url: string; ref: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/v2/create-pdf-from-html", {
    json: {
      body: input.html, css: input.css, data: input.data ?? {},
      settings: { paper_size: input.paperSize ?? "A4", orientation: input.landscape ? "0" : "1" },
    },
  });
  return { url: data.download_url, ref: data.transaction_ref };
}
