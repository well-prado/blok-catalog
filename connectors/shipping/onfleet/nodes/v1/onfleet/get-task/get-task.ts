// onfleet/get-task@1: Reads a task: who has it and whether it was delivered.
import { call, type Ctx, taskOf } from "../lib/client.ts";

type Input = { id: string };
type Output = {
  id: string;
  shortId: string;
  state: "unassigned" | "assigned" | "active" | "completed" | "unknown";
  trackingUrl: string;
  workerId: string | null;
  succeeded: boolean | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return taskOf((await call(ctx, "GET", `/tasks/${encodeURIComponent(input.id)}`)).data);
}
