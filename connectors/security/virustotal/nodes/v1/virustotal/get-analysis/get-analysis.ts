// virustotal/get-analysis@1: Reads a scan: how it goes, and the verdicts so far.
import { call, type Ctx, verdictOf } from "../lib/client.ts";

type Input = { analysisId: string };
type Output = {
  state: "queued" | "running" | "succeeded";
  stats: { malicious: number; suspicious: number; harmless: number; undetected: number };
  flagged: { engine: string; category: "malicious" | "suspicious"; result: string | null }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/analyses/${encodeURIComponent(input.analysisId)}`);
  const a = data.data.attributes;
  return { state: a.status === "completed" ? "succeeded" : a.status === "queued" ? "queued" : "running", ...verdictOf(a.stats, a.results) };
}
