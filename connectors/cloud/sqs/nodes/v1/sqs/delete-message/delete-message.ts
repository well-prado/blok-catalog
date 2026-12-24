// sqs/delete-message@1: Says a received message was handled: it leaves the queue.
import { type Ctx, ask } from "../lib/client.ts";

type Input = { queueUrl: string; receiptHandle: string };
type Output = { deleted: boolean };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  await ask(ctx, "DeleteMessage", { QueueUrl: input.queueUrl, ReceiptHandle: input.receiptHandle });
  return { deleted: true };
}
