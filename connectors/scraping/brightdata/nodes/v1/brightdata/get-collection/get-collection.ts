// brightdata/get-collection@1: Tells whether a collection is running, ready or failed.
import { call, type Ctx } from "../lib/client.ts";

type Input = { collectionId: string };
type Output = { state: "running" | "ready" | "failed" | "canceled"; error: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/datasets/v3/progress/${encodeURIComponent(input.collectionId)}`);
  const state = ["ready", "failed", "canceled"].includes(data.status) ? data.status : "running";
  return { state, error: data.error_message ?? null };
}
