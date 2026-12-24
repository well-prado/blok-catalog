// calendly/list-event-types@1: Lists the kinds of meeting that can be booked.
import { call, type Ctx, owner } from "../lib/client.ts";

type Input = { everyone?: boolean; limit?: number; pageToken?: string };
type Output = {
  eventTypes: { eventTypeUri: string; name: string; minutes: number; url: string; active: boolean }[];
  pageToken: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/event_types", { query: { ...(await owner(ctx, input.everyone)), count: input.limit ?? 20, page_token: input.pageToken } });
  return { eventTypes: data.collection.map((x: any) => ({ eventTypeUri: x.uri, name: x.name, minutes: x.duration, url: x.scheduling_url, active: x.active })), pageToken: data.pagination?.next_page_token ?? null };
}
