// cloudflare/create-record@1: Creates a DNS record. The same one twice is a conflict, so a retry makes no second.
import { call, type Ctx, recordOf } from "../lib/client.ts";

type Input = {
  zoneId: string;
  type: "A" | "AAAA" | "CNAME" | "TXT" | "MX" | "NS" | "PTR";
  name: string;
  content: string;
  ttl?: number;
  proxied?: boolean;
  priority?: number;
  comment?: string;
};
type Output = {
  record: { id: string; type: string; name: string; content: string | null; ttl: number; proxied: boolean; comment: string | null };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/zones/${encodeURIComponent(input.zoneId)}/dns_records`, {
    json: { type: input.type, name: input.name, content: input.content, ttl: input.ttl ?? 1, proxied: input.proxied, priority: input.priority, comment: input.comment },
  });
  return { record: recordOf(data.result) };
}
