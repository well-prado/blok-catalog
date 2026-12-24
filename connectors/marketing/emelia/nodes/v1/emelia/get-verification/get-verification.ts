// emelia/get-verification@1: Reads what emelia/verify-email@1 found. Ask again while state is running.
import { call, type Ctx } from "../lib/client.ts";

type Input = { jobId: string };
type Output = { state: "running" | "done" | "error"; email: string | null; qualification: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/tools/verify/email/${encodeURIComponent(input.jobId)}`);
  return { state: data.data.status, email: data.data.email || null, qualification: data.data.qualification || null };
}
