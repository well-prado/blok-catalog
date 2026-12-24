// gotify/send-notification@1: Sends a notification to whoever follows the application.
// Gotify takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = { message: string; title?: string; priority?: number; markdown?: boolean; openUrl?: string };
type Output = { status: "sent" | "maybe_sent"; id?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const extras = {
    ...(input.markdown ? { "client::display": { contentType: "text/markdown" } } : {}),
    ...(input.openUrl ? { "client::notification": { click: { url: input.openUrl } } } : {}),
  };
  const { data } = await call(ctx, "POST", "/message", {
    json: { message: input.message, title: input.title, priority: input.priority, extras: Object.keys(extras).length ? extras : undefined }, write: true,
  });
  return { status: "sent", id: String(data.id) };
}
