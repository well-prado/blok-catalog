// signl4/send-alert@1: Alerts the people on duty.
// SIGNL4 takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  title: string;
  message?: string;
  externalId?: string;
  service?: string;
  scenario?: "single_ack" | "multi_ack" | "emergency";
  location?: string;
  details?: Record<string, unknown>;
};
type Output = { status: "sent" | "maybe_sent"; eventId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "POST", "", {
    json: {
      ...input.details, Title: input.title, Message: input.message, "X-S4-ExternalID": input.externalId, "X-S4-Service": input.service, "X-S4-AlertingScenario": input.scenario,
      "X-S4-Location": input.location, "X-S4-Status": "new",
    },
    write: true,
  });
  return { status: "sent", eventId: data.eventId };
}
