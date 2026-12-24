// cloudflare/delete-record@1: Deletes a DNS record.
import { call, type Ctx } from "../lib/client.ts";

type Input = { zoneId: string; recordId: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "DELETE", `/zones/${encodeURIComponent(input.zoneId)}/dns_records/${encodeURIComponent(input.recordId)}`);
  return { deleted: true };
}
