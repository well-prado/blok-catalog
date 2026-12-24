// home-assistant/call-action@1: Runs an action (the old name is service), such as light.turn_on, and waits until
// it is done.
// Home Assistant takes no idempotency key, so a step that has started before does nothing and answers maybe_done.
import { call, type Ctx, stateOf } from "../lib/client.ts";

type Input = { action: string; entityId?: string; data?: Record<string, unknown> };
type Output = {
  status: "done" | "maybe_done";
  changed?: { entityId: string; state: string; attributes: unknown; changedAt: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_done" };
  const { data } = await call(ctx, "POST", `/api/services/${input.action.replace(".", "/")}`, { json: { ...input.data, entity_id: input.entityId }, write: true });
  return { status: "done", changed: (data ?? []).map(stateOf) };
}
