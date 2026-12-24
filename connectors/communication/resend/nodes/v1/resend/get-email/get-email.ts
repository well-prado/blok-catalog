// resend/get-email@1: Says what became of an email: delivered, opened, bounced.
import { call, type Ctx } from "../lib/client.ts";

type Input = { emailId: string };
type Output = {
  emailId: string;
  lastEvent: string;
  subject: string;
  from: string;
  to: string[];
  createdAt: string;
  scheduledAt: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/emails/${encodeURIComponent(input.emailId)}`);
  return { emailId: data.id, lastEvent: data.last_event ?? "", subject: data.subject ?? "", from: data.from, to: data.to, createdAt: data.created_at, scheduledAt: data.scheduled_at ?? null };
}
