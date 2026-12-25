// virustotal/get-url-report@1: Reads what is known of an address; not_found when nobody asked for it yet.
import { call, type Ctx, reportOf } from "../lib/client.ts";

type Input = { url: string };
type Output = {
  stats: { malicious: number; suspicious: number; harmless: number; undetected: number };
  flagged: { engine: string; category: "malicious" | "suspicious"; result: string | null }[];
  reputation: number;
  analyzedAt: string | null;
  finalUrl: string | null;
  title: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/urls/${Buffer.from(input.url).toString("base64url")}`);
  const a = data.data.attributes;
  return { ...reportOf(a), finalUrl: a.last_final_url ?? null, title: a.title ?? null };
}
