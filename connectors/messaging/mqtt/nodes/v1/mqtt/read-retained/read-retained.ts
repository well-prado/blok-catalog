// mqtt/read-retained@1: the last retained message of each topic a filter matches (a device's state, a sensor's last
// value). MQTT does not say when it has sent them all, so the node waits until none has come for `quietMs`.
import { session, subscribe, valueOf, type Ctx, type Format } from "../lib/mqtt.ts";

type Input = { topics: string[]; quietMs?: number; limit?: number; format?: Format };
type Output = { messages: { topic: string; value: unknown }[]; more: boolean };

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
    await subscribe(client, input.topics, 0);
    last = Math.max(last, Date.now());
    while (found.size <= limit && Date.now() - last < quiet) await new Promise((r) => setTimeout(r, 20));
    const messages = [...found].map(([topic, value]) => ({ topic, value })).sort((a, b) => (a.topic < b.topic ? -1 : 1));
    return { messages: messages.slice(0, limit), more: messages.length > limit };
  });
}
