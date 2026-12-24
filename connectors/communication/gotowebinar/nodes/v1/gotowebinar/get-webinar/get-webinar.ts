// gotowebinar/get-webinar@1: Reads a webinar and how many signed up.
import { call, type Ctx, exact, path, webinarOf } from "../lib/client.ts";

type Input = { webinarKey: string };
type Output = {
  webinar: { webinarKey: string; subject: string; description: string; startsAt: string | null; endsAt: string | null; timezone: string; registrationUrl: string };
  registrants: number;
  inSession: boolean;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const data = exact((await call(ctx, "GET", path(ctx, input.webinarKey))).bytes);
  return { webinar: webinarOf(data), registrants: data.numberOfRegistrants ?? 0, inSession: data.inSession ?? false };
}
