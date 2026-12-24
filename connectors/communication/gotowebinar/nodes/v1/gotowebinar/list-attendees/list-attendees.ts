// gotowebinar/list-attendees@1: Lists who came to a webinar and how long they stayed, over all its sessions.
import { call, type Ctx, exact, path } from "../lib/client.ts";

type Input = { webinarKey: string; page?: number; limit?: number };
type Output = {
  attendees: { registrantKey: string; sessionKey: string; firstName: string; lastName: string; email: string; seconds: number }[];
  total: number;
  pages: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const data = exact((await call(ctx, "GET", `${path(ctx, input.webinarKey)}/attendees`, { query: { page: input.page ?? 0, size: input.limit ?? 100 } })).bytes);
  const attendees = (data._embedded?.attendeeParticipationResponses ?? []).map((x: any) => ({
    registrantKey: String(x.registrantKey), sessionKey: String(x.sessionKey), firstName: x.firstName ?? "", lastName: x.lastName ?? "", email: x.email, seconds: x.attendanceTimeInSeconds ?? 0,
  }));
  return { attendees, total: data.page?.totalElements ?? 0, pages: data.page?.totalPages ?? 0 };
}
