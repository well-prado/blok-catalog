// phantombuster/get-run@1: Reads how a run is going.
import { call, type Ctx } from "../lib/client.ts";

type Input = { containerId: string };
type Output = { state: string; done: boolean; exitCode: number | null; endReason: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/containers/fetch", { query: { id: input.containerId } });
  return { state: data.status, done: ["finished", "launch error"].includes(data.status), exitCode: data.exitCode ?? null, endReason: data.endType ?? null };
}
