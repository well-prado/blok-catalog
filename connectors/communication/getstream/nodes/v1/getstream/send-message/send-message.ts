// getstream/send-message@1: Sends a message to a channel as one of the app's users.
// A step that has started before sends nothing and answers maybe_sent: a second call could send it twice.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  channelType?: string;
  channelId: string;
  userId: string;
  text: string;
  parentId?: string;
  attachments?: Record<string, unknown>[];
  silent?: boolean;
  skipPush?: boolean;
  custom?: Record<string, unknown>;
};
type Output = {
  status: "sent" | "maybe_sent";
  id: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  // Stream takes an id of ours of up to 255 characters, without "," or "%".
  const id = (ctx.stepKey ?? crypto.randomUUID()).replace(/[,%]/g, "_").slice(-255);
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", id };
  const { data } = await call(ctx, "POST", `/channels/${encodeURIComponent(input.channelType ?? "messaging")}/${encodeURIComponent(input.channelId)}/message`, {
    json: {
      message: { ...input.custom, id, text: input.text, user_id: input.userId, parent_id: input.parentId, attachments: input.attachments, silent: input.silent },
      skip_push: input.skipPush,
    },
    write: true,
  });
  return { status: "sent", id: data?.message?.id ?? id };
}
