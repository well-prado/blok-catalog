// creatomate/get-render@1: Tells whether a render is ready, and where its file is.
import { call, type Ctx } from "../lib/client.ts";

type Input = { renderId: string };
type Output = {
  renderId: string;
  state: "running" | "succeeded" | "failed";
  url: string | null;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  error: string | null;
  reference: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/renders/${encodeURIComponent(input.renderId)}`);
  const state = data.status === "succeeded" || data.status === "failed" ? data.status : "running";
  return {
    renderId: data.id, state, url: state === "succeeded" ? data.url : null, // the address comes before the file exists
    width: data.width ?? null, height: data.height ?? null, durationSeconds: data.duration ?? null, error: data.error_message ?? null, reference: data.metadata ?? null,
  };
}
