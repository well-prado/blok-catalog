// discord/create-channel@1: Creates a channel in a server.
// Discord takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, TYPES } from "../lib/client.ts";

type Input = {
  guildId: string;
  name: string;
  type?: "text" | "voice" | "category" | "announcement" | "forum" | "stage";
  topic?: string;
  parentId?: string;
};
type Output = { status: "created" | "maybe_created"; channelId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/guilds/${input.guildId}/channels`, {
    json: { name: input.name, type: TYPES[input.type ?? "text"], topic: input.topic, parent_id: input.parentId }, write: true,
  });
  return { status: "created", channelId: data.id };
}
