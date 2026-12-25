// cloudflare/update-record@1: Changes the fields given of a DNS record.
import { call, type Ctx, recordOf } from "../lib/client.ts";

type Input = {
  zoneId: string;
  recordId: string;
  type?: "A" | "AAAA" | "CNAME" | "TXT" | "MX" | "NS" | "PTR";
  name?: string;
  content?: string;
  ttl?: number;
  proxied?: boolean;
  priority?: number;
  comment?: string;
};
type Output = {
  record: { id: string; type: string; name: string; content: string | null; ttl: number; proxied: boolean; comment: string | null };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PATCH", `/zones/${encodeURIComponent(input.zoneId)}/dns_records/${encodeURIComponent(input.recordId)}`, {
    json: { type: input.type, name: input.name, content: input.content, ttl: input.ttl, proxied: input.proxied, priority: input.priority, comment: input.comment },
  });
  return { record: recordOf(data.result) };
}
