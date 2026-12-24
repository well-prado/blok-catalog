// firecrawl/scrape-page@1: Opens one page and answers its text as Markdown, and the data you ask for.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  url: string;
  mainContentOnly?: boolean;
  extract?: { prompt?: string; schema?: Record<string, unknown> };
  links?: boolean;
  waitForMs?: number;
  country?: string;
  maxAgeSeconds?: number;
};
type Output = {
  url: string;
  status: number | null;
  title: string | null;
  markdown: string;
  links?: string[];
  data?: unknown;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data: { data } } = await call(ctx, "POST", "/scrape", {
    json: {
      url: input.url, onlyMainContent: input.mainContentOnly ?? true, waitFor: input.waitForMs,
      formats: ["markdown", ...(input.links ? ["links"] : []), ...(input.extract ? [{ type: "json", ...input.extract }] : [])],
      location: input.country ? { country: input.country } : undefined, maxAge: input.maxAgeSeconds === undefined ? undefined : input.maxAgeSeconds * 1000,
    },
  });
  const meta = data.metadata ?? {};
  return {
    url: meta.url ?? meta.sourceURL ?? input.url, status: meta.statusCode ?? null, title: [meta.title].flat()[0] ?? null, markdown: data.markdown ?? "",
    ...(input.links ? { links: data.links ?? [] } : {}), ...(input.extract ? { data: data.json ?? null } : {}),
  };
}
