// vapi/start-call@1: Has an assistant call a phone, now or later.
// Vapi takes no idempotency key, so a step that has started before does nothing and answers maybe_started.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  assistantId: string;
  phoneNumberId: string;
  to: string;
  customerName?: string;
  variables?: Record<string, unknown>;
  scheduledAt?: string;
  name?: string;
};
type Output = { status: "started" | "maybe_started"; callId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_started" };
  const { data } = await call(ctx, "POST", "/call", {
    json: {
      assistantId: input.assistantId, phoneNumberId: input.phoneNumberId, customer: { number: input.to, name: input.customerName }, name: input.name,
      assistantOverrides: input.variables && { variableValues: input.variables }, schedulePlan: input.scheduledAt ? { earliestAt: input.scheduledAt } : undefined,
    },
    write: true,
  });
  return { status: "started", callId: data.id };
}
