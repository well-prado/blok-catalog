// calendly/list-free-times@1: Lists the times an event type can be booked, within 31 days.
import { call, type Ctx } from "../lib/client.ts";

type Input = { eventTypeUri: string; from: string; to: string };
type Output = { times: { startsAt: string; url: string; places: number }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/event_type_available_times", { query: { event_type: input.eventTypeUri, start_time: input.from, end_time: input.to } });
  const free = data.collection.filter((x: any) => x.status === "available");
  return { times: free.map((x: any) => ({ startsAt: x.start_time, url: x.scheduling_url, places: Number(x.invitees_remaining ?? 1) })) };
}
