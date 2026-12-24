// leonardo/get-generation@1: Tells whether a generation is ready, and where its files are.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { generationId: string };
type Output = {
  generationId: string;
  state: "running" | "succeeded" | "failed";
  files: { id: string; url: string; videoUrl: string | null; nsfw: boolean }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/v1/generations/${encodeURIComponent(input.generationId)}`);
  const made = data.generations_by_pk;
  if (!made) throw fail("not_found", "no generation has this id");
  const state = made.status === "COMPLETE" ? "succeeded" : made.status === "FAILED" ? "failed" : "running";
  const files = (made.generated_images ?? []).map((f: any) => ({ id: f.id, url: f.url ?? "", videoUrl: f.motionMP4URL ?? null, nsfw: f.nsfw === true }));
  return { generationId: made.id ?? input.generationId, state, files };
}
