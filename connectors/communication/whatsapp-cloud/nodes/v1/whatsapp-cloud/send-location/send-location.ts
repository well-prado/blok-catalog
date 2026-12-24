// whatsapp-cloud/send-location@1: Sends a point on the map, with a name and an address.
// WhatsApp takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { type Ctx, message } from "../lib/client.ts";

type Input = { to: string; latitude: number; longitude: number; name?: string; address?: string };
type Output = { status: "sent" | "maybe_sent"; messageId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { to, ...location } = input;
  return message(ctx, to, "location", location);
}
