// nats/set-key@1: writes one key of a key-value bucket. The write carries the step's key in no field NATS could drop a
// repeat by, so a step that starts again and finds its own value there answers that revision.
import { bucket, bytesOf, fail, keyOf, nameOf, session, type Ctx } from "../lib/nats.ts";

type Input = { bucket: string; key: string; value?: unknown; contentBase64?: string; ifRevision?: number };
type Output = { revision: number };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const key = keyOf(input.key);
  const body = bytesOf(input.value, input.contentBase64, "value");
  return session(ctx, "upstream_unavailable", async (nc) => {
    const kv = await bucket(nc, input.bucket);
    if ((ctx.stepStarts ?? 1) > 1) {
      const now = await kv.get(key);
      const ours = now?.operation === "PUT" && Buffer.from(now.value).equals(body) && now.revision > (input.ifRevision ?? -1);
      if (ours) return { revision: now.revision };
    }
    try {
      if (input.ifRevision === undefined) return { revision: await kv.put(key, body) };
      // create() also takes a key that was deleted, whose last revision is not 0.
      return { revision: await (input.ifRevision === 0 ? kv.create(key, body) : kv.update(key, body, input.ifRevision)) };
    } catch (e) {
      const error = nameOf(e) as Error & { code?: string };
      throw error.code === "conflict" ? fail("conflict", `"${key}" is not at revision ${input.ifRevision} (${error.message})`) : error;
    }
  });
}
