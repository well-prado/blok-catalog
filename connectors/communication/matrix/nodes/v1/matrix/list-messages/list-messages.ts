// matrix/list-messages@1: Encrypted and redacted messages are left out: they have no body to read.
import { call, type Ctx } from "../lib/client.ts";

type Input = { room: string; limit?: number; from?: string };
type Output = { messages: { id: string; sender: string; text: string; sentAt: number }[]; next: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/_matrix/client/v3/rooms/${encodeURIComponent(input.room)}/messages`, { query: { dir: "b", limit: input.limit ?? 25, from: input.from } });
  const messages = data.chunk.filter((x: any) => x.type === "m.room.message" && typeof x.content?.body === "string");
  return {
    messages: messages.map((x: any) => ({ id: x.event_id, sender: x.sender, text: x.content.body, sentAt: x.origin_server_ts })),
    next: data.end ?? null,
  };
}
