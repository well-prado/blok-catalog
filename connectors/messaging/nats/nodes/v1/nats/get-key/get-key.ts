// nats/get-key@1: reads one key of a key-value bucket.
import { bucket, keyOf, session, valueOf, type Ctx, type Format } from "../lib/nats.ts";

type Input = { bucket: string; key: string; format?: Format };
type Output = { found: boolean; value: unknown; revision: number | null; updatedAt: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const key = keyOf(input.key);
  return session(ctx, "upstream_unavailable", async (nc) => {
    const entry = await (await bucket(nc, input.bucket)).get(key);
    if (!entry || entry.operation !== "PUT") return { found: false, value: null, revision: null, updatedAt: null };
    return { found: true, value: valueOf(entry.value, input.format), revision: entry.revision, updatedAt: entry.created.toISOString() };
  });
}
