// ntfy/publish-file@1: Sends a notification with a file you hold, 15 MB at most on ntfy.sh.
// ntfy takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  topic: string;
  filename: string;
  contentBase64: string;
  message?: string;
  title?: string;
  priority?: number;
  tags?: string[];
  sequenceId?: string;
};
type Output = { status: "sent" | "maybe_sent"; id?: string; sequenceId?: string; fileUrl?: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "PUT", `/${input.topic}`, {
    query: { filename: input.filename, message: input.message, title: input.title, priority: input.priority, tags: input.tags?.join(","), "sequence-id": input.sequenceId },
    body: Buffer.from(input.contentBase64, "base64"), write: true,
  });
  return { status: "sent", id: data.id, sequenceId: data.sequence_id ?? data.id, fileUrl: data.attachment?.url ?? null };
}
