// json2video/get-reel@1: Tells whether a reel is ready, and where its file is.
import { call, type Ctx } from "../lib/client.ts";

type Input = { reelId: string };
type Output = {
  reelId: string;
  state: "running" | "waiting" | "succeeded" | "failed";
  title: string | null;
  url: string | null;
  error: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/reels/${encodeURIComponent(input.reelId)}`);
  const { reel } = data;
  const states = { done: "succeeded", error: "failed", waiting: "waiting" } as const;
  const error = reel.error ? String(reel.error.message ?? reel.error.code ?? reel.error) : null;
  return { reelId: reel.id, state: states[reel.status as keyof typeof states] ?? "running", title: reel.title ?? null, url: reel.video?.url ?? null, error };
}
