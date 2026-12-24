// virustotal/get-domain-report@1: Reads what is known of a domain.
import { call, type Ctx, reportOf } from "../lib/client.ts";

type Input = { domain: string };
type Output = {
  stats: { malicious: number; suspicious: number; harmless: number; undetected: number };
  flagged: { engine: string; category: "malicious" | "suspicious"; result: string | null }[];
  reputation: number;
  analyzedAt: string | null;
  registrar: string | null;
  createdAt: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/domains/${encodeURIComponent(input.domain)}`);
  const a = data.data.attributes;
  return { ...reportOf(a), registrar: a.registrar ?? null, createdAt: a.creation_date ? new Date(a.creation_date * 1000).toISOString() : null };
}
