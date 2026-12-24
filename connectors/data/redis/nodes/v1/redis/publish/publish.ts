// redis/publish@1: PUBLISH. A subscriber would get a repeat as a new message, so a step that has started before
// publishes nothing and answers maybe_published.
import { client, failure, type Ctx } from "../lib/redis";

type Output = { status: "published" | "maybe_published"; receivers?: number };

export default async function execute(input: { channel: string; message: string }, ctx: Ctx): Promise<Output> {
  const redis = client(ctx);
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_published" };
  try {
    return { status: "published", receivers: Number(await redis.send("PUBLISH", [input.channel, input.message])) };
  } catch (e) {
    throw failure(e);
  }
}
