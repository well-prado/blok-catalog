// calendly/list-invitees@1: Lists who booked an event, with their answers.
import { call, type Ctx, uuidOf } from "../lib/client.ts";

type Input = { eventUri: string; limit?: number; pageToken?: string };
type Output = {
  invitees: { inviteeUri: string; name: string; email: string; inviteeStatus: string; timezone: string | null; answers: { question: string; answer: string }[]; cancelUrl: string; rescheduleUrl: string; noShow: boolean }[];
  pageToken: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/scheduled_events/${uuidOf(input.eventUri)}/invitees`, { query: { count: input.limit ?? 20, page_token: input.pageToken } });
  const invitees = data.collection.map((x: any) => ({
    inviteeUri: x.uri, name: x.name, email: x.email, inviteeStatus: x.status, timezone: x.timezone ?? null, answers: (x.questions_and_answers ?? []).map((q: any) => ({ question: q.question, answer: q.answer })),
    cancelUrl: x.cancel_url, rescheduleUrl: x.reschedule_url, noShow: Boolean(x.no_show),
  }));
  return { invitees, pageToken: data.pagination?.next_page_token ?? null };
}
