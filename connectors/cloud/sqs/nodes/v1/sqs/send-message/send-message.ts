// sqs/send-message@1: Puts a message on a queue.
import { type Ctx, ask } from "../lib/client.ts";
import { createHash } from "node:crypto";

type Input = { queueUrl: string; body: string; delaySeconds?: number; groupId?: string; deduplicationId?: string };
type Output = { status: "sent" | "maybe_sent"; id?: string };

const fifo = (input: Input) => input.queueUrl.endsWith(".fifo");

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (!fifo(input) && (ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const own = ctx.stepKey ? createHash("sha256").update(ctx.stepKey).digest("hex") : undefined; // the key itself may be too long or hold other characters
  const data = await ask(ctx, "SendMessage", {
    QueueUrl: input.queueUrl, MessageBody: input.body, DelaySeconds: input.delaySeconds, MessageGroupId: input.groupId,
    MessageDeduplicationId: fifo(input) ? (input.deduplicationId ?? own) : undefined,
  }, !fifo(input));
  return { status: "sent", id: data.MessageId };
}
