// zoom/delete-meeting@1: Cancels a meeting, telling the registrants if asked.
import { call, type Ctx } from "../lib/client.ts";

type Input = { meetingId: string; notify?: boolean };
type Output = { id: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await call(ctx, "DELETE", `/v2/meetings/${encodeURIComponent(input.meetingId)}`, { query: { cancel_meeting_reminder: input.notify } });
  return { id: input.meetingId };
}
