// llamaparse/get-parse@1: Reads a parse job: how it goes, and once it ends the document's pages.
import { call, type Ctx, stateOf, whyOf } from "../lib/client.ts";

type Input = { jobId: string; text?: boolean };
type Output = {
  state: "queued" | "running" | "succeeded" | "failed";
  markdown: string | null;
  text: string | null;
  pages: { number: number; markdown: string; error: string | null }[];
  error: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = `/api/v2/parse/${encodeURIComponent(input.jobId)}`;
  const { data } = await call(ctx, "GET", path);
  const state = stateOf(data.job.status);
  if (state !== "succeeded") return { state, markdown: null, text: null, pages: [], error: whyOf(data.job) };
  const expand = new URLSearchParams([["expand", "markdown"], ...(input.text ? [["expand", "text"]] : [])]);
  const done = (await call(ctx, "GET", `${path}?${expand}`)).data;
  const pages = (done.markdown?.pages ?? []).map((p: any) => ({ number: p.page_number, markdown: p.markdown ?? "", error: p.success === false ? (p.error ?? "unknown") : null }));
  return {
    state, markdown: pages.map((p: any) => p.markdown).join("\n\n"), text: input.text ? (done.text?.pages ?? []).map((p: any) => p.text).join("\n\n") : null, pages, error: null,
  };
}
