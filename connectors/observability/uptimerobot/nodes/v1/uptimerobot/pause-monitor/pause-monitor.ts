// uptimerobot/pause-monitor@1: Stops a monitor's checks and alerts, e.g. during a deploy.
import { call, type Ctx, monitorOf } from "../lib/client.ts";

type Input = { id: string };
type Output = { monitor: { id: string; name: string; url: string; type: string; status: string; interval: number } };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  return { monitor: monitorOf((await call(ctx, "POST", `/monitors/${encodeURIComponent(input.id)}/pause`, { json: {} })).data) };
}
