// virustotal/get-file-report@1: Reads what is known of a file by its hash, without sending it; not_found when
// VirusTotal never saw it.
import { call, type Ctx, reportOf } from "../lib/client.ts";

type Input = { hash: string };
type Output = {
  stats: { malicious: number; suspicious: number; harmless: number; undetected: number };
  flagged: { engine: string; category: "malicious" | "suspicious"; result: string | null }[];
  reputation: number;
  analyzedAt: string | null;
  name: string | null;
  type: string | null;
  size: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/files/${input.hash}`);
  const a = data.data.attributes;
  return { ...reportOf(a), name: a.meaningful_name ?? null, type: a.type_description ?? null, size: a.size ?? 0 };
}
