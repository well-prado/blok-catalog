// gotowebinar/create-webinar@1: Schedules a webinar.
// GoTo Webinar takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, exact, path } from "../lib/client.ts";

type Input = { subject: string; startsAt: string; endsAt: string; description?: string; timezone?: string };
type Output = { status: "created" | "maybe_created"; webinarKey?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { bytes } = await call(ctx, "POST", path(ctx), {
    json: { subject: input.subject, description: input.description, times: [{ startTime: input.startsAt, endTime: input.endsAt }], timeZone: input.timezone },
    write: true,
  });
  return { status: "created", webinarKey: String(exact(bytes).webinarKey) };
}
