// nats/delete-key@1: deletes one key of a key-value bucket; one that is not there is no error.
import { bucket, keyOf, session, type Ctx } from "../lib/nats.ts";

type Input = { bucket: string; key: string; purge?: boolean };
type Output = { status: "deleted" | "not_found" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const key = keyOf(input.key);
  return session(ctx, "upstream_unavailable", async (nc) => {
    const kv = await bucket(nc, input.bucket);
    const entry = await kv.get(key);
    const there = entry?.operation === "PUT";
    // A deleted key still holds its history, which purge drops.
    if (entry && input.purge) await kv.purge(key);
    else if (there) await kv.delete(key);
    return { status: there ? "deleted" : "not_found" };
  });
}
