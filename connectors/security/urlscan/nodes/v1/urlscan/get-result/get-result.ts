// urlscan/get-result@1: urlscan answers 404 both while a scan runs and for an id it never gave: pending means
// either.
import { call, type Ctx } from "../lib/client.ts";

type Input = { id: string };
type Output = {
  status: "done" | "pending";
  malicious?: boolean;
  score?: number;
  categories?: string[];
  brands?: string[];
  url?: string;
  domain?: string;
  ip?: string;
  country?: string;
  title?: string;
  screenshotUrl?: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  let data: any;
  try {
    ({ data } = await call(ctx, "GET", `/api/v1/result/${encodeURIComponent(input.id)}/`));
  } catch (e: any) {
    if (e.code === "not_found") return { status: "pending" };
    throw e;
  }
  const verdict = data.verdicts?.overall ?? {};
  return {
    status: "done", malicious: verdict.malicious === true, score: Math.trunc(verdict.score ?? 0), categories: verdict.categories ?? [], brands: (verdict.brands ?? []).map((x: any) => x.name ?? x),
    url: data.page?.url ?? "", domain: data.page?.domain ?? "", ip: data.page?.ip ?? "", country: data.page?.country ?? "", title: data.page?.title ?? "", screenshotUrl: data.task?.screenshotURL ?? "",
  };
}
