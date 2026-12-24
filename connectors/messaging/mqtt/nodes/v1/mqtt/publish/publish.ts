// mqtt/publish@1: publishes one message, with QoS 1 by default (the broker answers that it has it). MQTT takes no
// idempotency key: a step that has started before publishes nothing and answers maybe_sent, unless atLeastOnce is on.
import { fail, session, within, type Ctx } from "../lib/mqtt.ts";

type Input = { topic: string; message?: unknown; contentBase64?: string; qos?: 0 | 1 | 2; retain?: boolean; atLeastOnce?: boolean };
type Output = { status: "sent" | "maybe_sent" };

const ACK_TIMEOUT_MS = 15_000;

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if (/[+#\0]/.test(input.topic)) throw fail("invalid_input", "a topic to publish to holds no + or #");
  if ((input.message === undefined) === (input.contentBase64 === undefined)) throw fail("invalid_input", "give message or contentBase64, one of them");
  if (!input.atLeastOnce && (ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const body = input.contentBase64 !== undefined ? Buffer.from(input.contentBase64, "base64")
    : typeof input.message === "string" ? input.message : JSON.stringify(input.message);
  return session(ctx, "mqtt_not_sent", async (client) => {
    await within(client.publishAsync(input.topic, body, { qos: input.qos ?? 1, retain: input.retain ?? false }), ACK_TIMEOUT_MS);
    return { status: "sent" };
  });
}
