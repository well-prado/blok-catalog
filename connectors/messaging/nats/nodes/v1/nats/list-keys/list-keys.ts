// nats/list-keys@1: the keys of a key-value bucket, in name order.
import { bucket, session, type Ctx } from "../lib/nats.ts";

type Input = { bucket: string; filter?: string; limit?: number };
type Output = { keys: string[]; more: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return session(ctx, "upstream_unavailable", async (nc) => {
    const keys: string[] = [];
    // All of them, since the server sends them in the order they were written.
    for await (const key of await (await bucket(nc, input.bucket)).keys(input.filter)) keys.push(key);
    keys.sort();
    const limit = input.limit ?? 1000;
    return { keys: keys.slice(0, limit), more: keys.length > limit };
  });
}
