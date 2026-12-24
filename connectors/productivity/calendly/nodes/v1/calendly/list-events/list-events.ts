// calendly/list-events@1: Lists booked events by time, person or state.
import { call, type Ctx, owner } from "../lib/client.ts";

type Input = {
  everyone?: boolean;
  from?: string;
  to?: string;
  inviteeEmail?: string;
  status?: "active" | "canceled";
  limit?: number;
  pageToken?: string;
};
type Output = {
  events: { eventUri: string; name: string; eventStatus: string; startsAt: string; endsAt: string; location: string | null; hosts: string[]; invitees: number; eventTypeUri: string | null; cancelReason: string | null }[];
  pageToken: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", "/scheduled_events", {
    query: {
      ...(await owner(ctx, input.everyone)), min_start_time: input.from, max_start_time: input.to, invitee_email: input.inviteeEmail, status: input.status, sort: "start_time:asc",
      count: input.limit ?? 20, page_token: input.pageToken,
    },
  });
  const events = data.collection.map((x: any) => ({
    eventUri: x.uri, name: x.name ?? "", eventStatus: x.status, startsAt: x.start_time, endsAt: x.end_time, location: x.location?.join_url ?? x.location?.location ?? null,
    hosts: (x.event_memberships ?? []).map((m: any) => m.user_email ?? ""), invitees: x.invitees_counter?.active ?? 0, eventTypeUri: x.event_type ?? null, cancelReason: x.cancellation?.reason ?? null,
  }));
  return { events, pageToken: data.pagination?.next_page_token ?? null };
}
