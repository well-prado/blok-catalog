// rundeck/get-execution@1: Reads how an execution is.
import { call, type Ctx, executionOf } from "../lib/client.ts";

type Input = { id: number };
type Output = {
  execution: { id: number; status: string; url: string; project: string; jobId: string | null; startedAt: string | null; endedAt: string | null };
  finished: boolean;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/api/24/execution/${input.id}`);
  return { execution: executionOf(data), finished: Boolean(data["date-ended"]) };
}
