// onfleet/create-task@1: Creates a delivery or a pickup for the drivers.
// Onfleet takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, fail, type Ctx, taskOf } from "../lib/client.ts";

type Input = {
  address: string;
  recipientName?: string;
  recipientPhone?: string;
  notes?: string;
  pickup?: boolean;
  completeAfter?: number;
  completeBefore?: number;
  quantity?: number;
};
type Output = {
  status: "created" | "maybe_created";
  id?: string;
  shortId?: string;
  state?: "unassigned" | "assigned" | "active" | "completed" | "unknown";
  trackingUrl?: string;
  workerId?: string | null;
  succeeded?: boolean | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  if (input.recipientPhone && !input.recipientName) throw fail("invalid_input", "a recipient needs a name");
  const { data } = await call(ctx, "POST", "/tasks", {
    json: {
      destination: { address: { unparsed: input.address } }, recipients: input.recipientName ? [{ name: input.recipientName, phone: input.recipientPhone }] : [],
      notes: input.notes, pickupTask: input.pickup, completeAfter: input.completeAfter, completeBefore: input.completeBefore, quantity: input.quantity,
    },
    write: true,
  });
  return { status: "created", ...taskOf(data) };
}
