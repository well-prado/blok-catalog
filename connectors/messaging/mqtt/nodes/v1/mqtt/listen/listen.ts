// mqtt/listen@1: the source of a stream. It keeps a session at the broker under a fixed client id, so messages published while
// the app is down wait there, and acknowledges each (QoS 1) only after ctx.deliver stored it in the app's database.
import { session, subscribe, valueOf, within, type Ctx, type Format, type IPublishPacket } from "../lib/mqtt.ts";

type Input = { topics: string[]; clientId: string; format?: Format };
type Cursor = { topics: string[] };
type SourceMessage = { id: string; key: string; value: { topic: string; value: unknown; qos: number } };
type SourceCtx = Ctx & { listenMs?: number; cursor?: Cursor | null; deliver: (messages: SourceMessage[], cursor?: Cursor) => Promise<number> };

const LISTEN_MS = 5 * 60_000; // then it returns and the host calls it again; a test shortens it
const SESSION_DAYS = 7; // how long an MQTT 5 broker keeps the session of an app that is down

export default async function execute(input: Input, ctx: SourceCtx): Promise<{}> {
  const v5 = Number(ctx.connections?.mqtt?.version || 4) === 5;
  const options = {
    clientId: input.clientId,
    clean: false,
    ...(v5 ? { properties: { sessionExpiryInterval: SESSION_DAYS * 86_400 } } : {}),
  };
  let storing = Promise.resolve();
  let stopping = false;
  const store = async (packet: IPublishPacket) => {
    if (packet.retain) return; // the broker sends a topic's state again at each subscription: mqtt/read-retained@1 reads it
    const value = { topic: packet.topic, value: valueOf(Buffer.from(packet.payload), input.format), qos: packet.qos };
    await ctx.deliver([{ id: crypto.randomUUID(), key: packet.topic, value }]);
  };
  // Once stopping, a message is neither stored nor acknowledged: the session keeps it for the next call.
  const handle = (packet: IPublishPacket) => (stopping ? new Promise<void>(() => {}) : (storing = store(packet)));
  return session(ctx, "upstream_unavailable", async (client) => {
    const dropped = (ctx.cursor?.topics ?? []).filter((t) => !input.topics.includes(t));
    if (dropped.length) await within(client.unsubscribeAsync(dropped), 10_000); // the session would keep them
    await subscribe(client, input.topics, 1);
    await ctx.deliver([], { topics: input.topics });
    await new Promise((resolve) => setTimeout(resolve, ctx.listenMs ?? LISTEN_MS));
    stopping = true;
    await storing;
    await new Promise((resolve) => setTimeout(resolve, 0)); // its acknowledgement goes out before the session closes
    return {};
  }, options, handle);
}
