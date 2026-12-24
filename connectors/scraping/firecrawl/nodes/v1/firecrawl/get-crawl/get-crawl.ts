// firecrawl/get-crawl@1: Reads a crawl's state and its pages, a part at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = { crawlId: string; cursor?: string };
type Output = {
  state: "running" | "completed" | "failed" | "cancelled";
  done: number;
  total: number;
  pages: { url: string; title: string | null; markdown: string }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/crawl/${encodeURIComponent(input.crawlId)}`, { query: { skip: input.cursor } });
  const state = ["completed", "failed", "cancelled"].includes(data.status) ? data.status : "running";
  const pages = (data.data ?? []).map((p: any) => ({ url: p.metadata?.url ?? p.metadata?.sourceURL ?? "", title: [p.metadata?.title].flat()[0] ?? null, markdown: p.markdown ?? "" }));
  // Only the position goes out: the next address is never followed as it came.
  const cursor = data.next ? new URL(data.next).searchParams.get("skip") : null;
  return { state, done: data.completed ?? 0, total: data.total ?? 0, pages, cursor };
}
