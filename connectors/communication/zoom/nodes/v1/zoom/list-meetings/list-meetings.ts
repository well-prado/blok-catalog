// zoom/list-meetings@1: Lists a user's meetings, a page at a time.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  hostId?: string;
  type?: "scheduled" | "live" | "upcoming" | "previous_meetings";
  limit?: number;
  cursor?: string;
};
type Output = {
  meetings: { id: string; topic: string; startsAt: string | null; minutes: number; joinUrl: string }[];
  cursor: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/v2/users/${encodeURIComponent(input.hostId ?? "me")}/meetings`, {
    query: { type: input.type ?? "scheduled", page_size: input.limit ?? 30, next_page_token: input.cursor },
  });
  const meetings = data.meetings.map((m: any) => ({ id: String(m.id), topic: m.topic, startsAt: m.start_time ?? null, minutes: m.duration ?? 0, joinUrl: m.join_url }));
  return { meetings, cursor: data.next_page_token || null };
}
