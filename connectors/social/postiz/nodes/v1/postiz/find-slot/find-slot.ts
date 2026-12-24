// postiz/find-slot@1: Tells the next free time of a channel's calendar.
import { call, type Ctx } from "../lib/client.ts";

type Input = { channelId: string };
type Output = { at: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/find-slot/${encodeURIComponent(input.channelId)}`);
  const at = String(data.date);
  return { at: new Date(/(Z|[+-]\d\d:\d\d)$/.test(at) ? at : `${at}Z`).toISOString() }; // a server of your own answers UTC without saying so
}
