// sqs/receive-messages@1: Takes messages off a queue for a while: each comes back unless delete-message says it
// was handled.
import { type Ctx, ask } from "../lib/client.ts";

type Input = { queueUrl: string; limit?: number; waitSeconds?: number; visibilitySeconds?: number };
type Output = { messages: { id: string; receiptHandle: string; body: string; receives: number }[] };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const data = await ask(ctx, "ReceiveMessage", {
    QueueUrl: input.queueUrl, MaxNumberOfMessages: input.limit ?? 10, WaitTimeSeconds: input.waitSeconds, VisibilityTimeout: input.visibilitySeconds,
    MessageSystemAttributeNames: ["ApproximateReceiveCount"],
  });
  return {
    messages: (data.Messages ?? []).map((m: any) => ({ id: m.MessageId, receiptHandle: m.ReceiptHandle, body: m.Body, receives: Number(m.Attributes?.ApproximateReceiveCount ?? 1) })),
  };
}
