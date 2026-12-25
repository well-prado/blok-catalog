// cloudflare/read-page@1: Opens a page in a real browser and answers its Markdown.
import { call, type Ctx, accountOf } from "../lib/client.ts";

type Input = { url: string };
type Output = { markdown: string; title: string | null; finalUrl: string | null; pageStatus: number | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/accounts/${encodeURIComponent(accountOf(ctx))}/browser-rendering/markdown`, { json: { url: input.url } });
  return { markdown: data.result ?? "", title: data.meta?.title ?? null, finalUrl: data.meta?.finalUrl ?? null, pageStatus: data.meta?.status ?? null };
}
