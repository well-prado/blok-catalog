// ideogram/get-generation@1: Tells whether the images are ready, and where they are.
import { call, type Ctx } from "../lib/client.ts";

type Input = { generationId: string };
type Output = {
  generationId: string;
  state: "running" | "succeeded" | "failed";
  images: { url: string | null; safe: boolean; resolution: string | null; prompt: string | null }[];
  error: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/generations/${encodeURIComponent(input.generationId)}`);
  const state = data.status === "completed" ? "succeeded" : data.status === "failed" ? "failed" : "running";
  const images = (data.data ?? []).map((x: any) => ({ url: x.url || null, safe: x.is_image_safe !== false, resolution: x.resolution ?? null, prompt: x.prompt ?? null }));
  return { generationId: data.generation_id, state, images, error: data.failure_reason ?? null };
}
