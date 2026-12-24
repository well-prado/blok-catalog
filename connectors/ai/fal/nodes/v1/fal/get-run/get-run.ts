// fal/get-run@1: Reads a run: its place in the queue, and what the model made once it ends.
import { call, type Ctx } from "../lib/client.ts";

type Input = { model: string; runId: string };
type Output = {
  state: "queued" | "running" | "succeeded" | "failed";
  position: number | null;
  output: unknown;
  error: string | null;
};

// The queue knows a run by the app that owns the model: fal-ai/flux, not fal-ai/flux/schnell.
const appOf = (model: string) => {
  const parts = model.split("/").filter(Boolean);
  return parts.slice(0, ["workflows", "comfy"].includes(parts[0]!) ? 3 : 2).map(encodeURIComponent).join("/");
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const run = `/${appOf(input.model)}/requests/${encodeURIComponent(input.runId)}`;
  const { data } = await call(ctx, "GET", `${run}/status`);
  const none = { position: null, output: null, error: null };
  if (data.status === "IN_QUEUE") return { ...none, state: "queued", position: data.queue_position ?? null };
  if (data.status !== "COMPLETED") return { ...none, state: "running" };
  if (data.error) return { ...none, state: "failed", error: String(data.error) };
  try {
    return { ...none, state: "succeeded", output: (await call(ctx, "GET", run)).data };
  } catch (e: any) {
    // The result keeps the status the model ended with: a 422 here is the run's, not this request's.
    if (e.code !== "invalid_input") throw e;
    return { ...none, state: "failed", error: e.message };
  }
}
