// rabbitmq/publish@1: publishes one message to an exchange, or straight to a queue, and waits for the broker's confirm.
// RabbitMQ takes no idempotency key: a step that has started before publishes nothing and answers maybe_sent, unless
// atLeastOnce is on. Every start uses the same messageId, so a consumer can drop a repeat.
import { connect, fail, failure, type Ctx } from "../lib/rabbitmq.ts";

type Input = {
  queue?: string; exchange?: string; routingKey?: string; message?: unknown; contentBase64?: string; contentType?: string;
  headers?: Record<string, unknown>; messageId?: string; expiresInMs?: number; priority?: number; atLeastOnce?: boolean;
};
type Output = { status: "sent" | "maybe_sent"; messageId: string };

const CONFIRM_TIMEOUT_MS = 30_000;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((input.queue === undefined) === (input.exchange === undefined)) throw fail("invalid_input", "give queue or exchange, one of them");
  if ((input.message === undefined) === (input.contentBase64 === undefined)) throw fail("invalid_input", "give message or contentBase64, one of them");
  const messageId = input.messageId ?? ctx.stepKey ?? crypto.randomUUID();
  if (!input.atLeastOnce && (ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent", messageId };

  const text = typeof input.message === "string";
  const body = input.contentBase64 !== undefined ? Buffer.from(input.contentBase64, "base64") : Buffer.from(text ? (input.message as string) : JSON.stringify(input.message));
  const contentType = input.contentType ?? (input.contentBase64 !== undefined ? "application/octet-stream" : text ? "text/plain" : "application/json");

  const connection = await connect(ctx, "rabbitmq_not_sent");
  const channel = await connection.createConfirmChannel().catch((e) => Promise.reject(failure(e, "rabbitmq_not_sent")));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let unroutable = false;
  try {
    await new Promise<void>((resolve, reject) => {
      timer = setTimeout(() => reject(fail("upstream_unavailable", "RabbitMQ did not confirm the message in time; it may have been sent")), CONFIRM_TIMEOUT_MS);
      channel.on("error", (e) => reject(failure(e)));
      // After "error" when there is one, so the broker's own reason wins.
      channel.on("close", () => setTimeout(() => reject(failure({})), 50));
      channel.on("return", () => (unroutable = true)); // comes before the confirm
      channel.publish(input.exchange ?? "", input.queue ?? input.routingKey ?? "", body, {
        mandatory: true, persistent: true, messageId, contentType, headers: input.headers, priority: input.priority,
        expiration: input.expiresInMs, timestamp: Math.floor(Date.now() / 1000),
      }, (e) => {
        if (!e) resolve();
        else if (/nack/.test(e.message)) reject(fail("provider_rejected", "RabbitMQ refused the message (nack): is the queue full?"));
        // Any other: the channel closed, and "error" or "close" says why.
      });
    });
  } finally {
    clearTimeout(timer);
    await channel.close().catch(() => {});
  }
  if (unroutable) throw fail("not_found", input.queue !== undefined ? `no queue "${input.queue}"` : `no queue is bound to "${input.exchange}" for this routing key`);
  return { status: "sent", messageId };
}
