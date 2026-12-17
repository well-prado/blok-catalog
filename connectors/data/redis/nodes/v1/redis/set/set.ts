// redis/set@1: SET with an optional expiry (EX) and only when absent (NX). Redis takes no idempotency key. A plain SET
// writes the same value again, so it runs on every start of its step. With NX a repeat would find the key its own
// earlier start set and wrongly answer not_set, so a step that has started before sets nothing and answers maybe_set.
import { client, failure, type Ctx } from "../redis";

type Input = { key: string; value: string; ttlSeconds?: number; onlyIfAbsent?: boolean };
type Output = { status: "set" | "not_set" | "maybe_set" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const redis = client(ctx);
  if (input.onlyIfAbsent && (ctx.stepStarts ?? 1) > 1) return { status: "maybe_set" };
  const args = [input.key, input.value];
  if (input.ttlSeconds) args.push("EX", String(input.ttlSeconds));
  if (input.onlyIfAbsent) args.push("NX");
  try {
    return { status: (await redis.send("SET", args)) === null ? "not_set" : "set" };
  } catch (e) {
    throw failure(e);
  }
}
