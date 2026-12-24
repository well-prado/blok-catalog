// virustotal/get-ip-report@1: Reads what is known of an IP address.
import { call, type Ctx, reportOf } from "../lib/client.ts";

type Input = { ip: string };
type Output = {
  stats: { malicious: number; suspicious: number; harmless: number; undetected: number };
  flagged: { engine: string; category: "malicious" | "suspicious"; result: string | null }[];
  reputation: number;
  analyzedAt: string | null;
  country: string | null;
  network: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/ip_addresses/${encodeURIComponent(input.ip)}`);
  const a = data.data.attributes;
  return { ...reportOf(a), country: a.country ?? null, network: a.as_owner ?? null };
}
