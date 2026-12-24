// msgraph/delete-event@1: Takes an event off a calendar. When it is the organizer's, the people invited get a
// cancellation.
import { graph, mailbox, type GraphCtx as Ctx } from "../lib/client.ts";

type Input = { user?: string; eventId: string; message?: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = `${mailbox(ctx, input.user)}/events/${encodeURIComponent(input.eventId)}`;
  try {
    if (input.message === undefined) await graph(ctx, "DELETE", path);
    else await graph(ctx, "POST", `${path}/cancel`, { body: { comment: input.message } });
    return { deleted: true };
  } catch (e: any) {
    if (e?.code === "not_found") return { deleted: false };
    throw e;
  }
}
