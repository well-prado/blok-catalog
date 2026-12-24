// matrix/send-message@1: Posts a message to a room, once however often the step is retried.
import { call, type Ctx } from "../lib/client.ts";

type Input = { channel: string; text: string; html?: string; threadId?: string; notice?: boolean };
type Output = { id: string; provider: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const txn = encodeURIComponent(ctx.stepKey ?? crypto.randomUUID());
  const { data } = await call(ctx, "PUT", `/_matrix/client/v3/rooms/${encodeURIComponent(input.channel)}/send/m.room.message/${txn}`, {
    json: {
      msgtype: input.notice ? "m.notice" : "m.text", body: input.text,
      ...(input.html ? { format: "org.matrix.custom.html", formatted_body: input.html } : {}),
      ...(input.threadId ? { "m.relates_to": { rel_type: "m.thread", event_id: input.threadId } } : {}),
    },
  });
  return { id: data.event_id, provider: "matrix" };
}
