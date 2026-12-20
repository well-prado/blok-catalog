// whatsapp-cloud/mark-read@1: marks an incoming message as read (Cloud API POST /<phoneNumberId>/messages, status read).
// The token comes only from the step's `whatsapp` connection. A second read receipt changes nothing, so unlike the
// sends this acts on every start of the step (and a timeout is safe to retry).
import { connection, fail, post, type Conn } from "../lib/graph.ts";

type Input = { messageId: string };
type Ctx = { connections?: { whatsapp?: Conn } };
type Output = { status: "read"; messageId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const conn = connection(ctx);
  if (!input.messageId?.trim()) throw fail("invalid_input", "messageId is empty");
  await post(conn, { messaging_product: "whatsapp", status: "read", message_id: input.messageId });
  return { status: "read", messageId: input.messageId };
}
