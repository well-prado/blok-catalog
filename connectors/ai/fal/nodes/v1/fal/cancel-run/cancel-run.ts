// fal/cancel-run@1: Takes a run out of the queue, or asks a running one to stop.
import { call, type Ctx } from "../lib/client.ts";

type Input = { model: string; runId: string };
type Output = { state: "canceling" | "already_ended" };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const app = input.model.split("/").filter(Boolean).slice(0, 2).map(encodeURIComponent).join("/");
  try {
    await call(ctx, "PUT", `/${app}/requests/${encodeURIComponent(input.runId)}/cancel`);
    return { state: "canceling" };
  } catch (e: any) {
    if (e.code === "invalid_input" && e.message === "ALREADY_COMPLETED") return { state: "already_ended" };
    throw e;
  }
}
