// mqtt/read-retained@1: the last retained message of each topic a filter matches (a device's state, a sensor's last
// value). MQTT does not say when it has sent them all, so the node waits until none has come for `quietMs`.
import { fail, session, within, type Ctx } from "../lib/mqtt.ts";

type Input = { topics: string[]; quietMs?: number; limit?: number; format?: "text" | "json" | "base64" };
type Output = { messages: { topic: string; value: unknown }[]; more: boolean };

const SUBACK_TIMEOUT_MS = 10_000;
const REFUSED = 128;

function valueOf(bytes: Buffer, format: Input["format"]): unknown {
  if (format === "base64") return bytes.toString("base64");
  const text = bytes.toString("utf8");
  if (format !== "json") return text;
  try {
    return JSON.parse(text);
  } catch {
    return text; // one message that is not JSON does not hold the others
  }
}

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const limit = input.limit ?? 100;
  const quiet = input.quietMs ?? 500;
  return session(ctx, "upstream_unavailable", async (client) => {
    const found = new Map<string, unknown>();
    let last = 0;
    client.on("message", (topic, payload, packet) => {
      if (!packet.retain) return; // published just now, not retained
      last = Date.now();
      found.set(topic, valueOf(payload, input.format));
    });
    const granted = await within(client.subscribeAsync(input.topics, { qos: 0 }), SUBACK_TIMEOUT_MS);
    const refused = granted.find((g) => g.qos >= REFUSED);
    if (refused) throw fail("forbidden", `the broker refused the subscription to "${refused.topic}"`);
    last = Math.max(last, Date.now());
    while (found.size <= limit && Date.now() - last < quiet) await new Promise((r) => setTimeout(r, 20));
    const messages = [...found].map(([topic, value]) => ({ topic, value })).sort((a, b) => (a.topic < b.topic ? -1 : 1));
    return { messages: messages.slice(0, limit), more: messages.length > limit };
  });
}
