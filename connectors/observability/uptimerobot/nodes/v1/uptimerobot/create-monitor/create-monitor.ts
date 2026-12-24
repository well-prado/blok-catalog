// uptimerobot/create-monitor@1: Starts watching an address over HTTP.
// UptimeRobot takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, monitorOf } from "../lib/client.ts";

type Input = { name: string; url: string; interval?: number; timeout?: number; tags?: string[] };
type Output = {
  status: "created" | "maybe_created";
  monitor?: { id: string; name: string; url: string; type: string; status: string; interval: number };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/monitors", {
    json: { type: "HTTP", friendlyName: input.name, url: input.url, interval: input.interval ?? 300, timeout: input.timeout ?? 30, tagNames: input.tags },
    write: true,
  });
  return { status: "created", monitor: monitorOf(data) };
}
