// ntfy/list-messages@1: Reads the messages a topic still keeps (12 hours on ntfy.sh), oldest first.
import { call, type Ctx, messageOf } from "../lib/client.ts";

type Input = { topic: string; since?: string; scheduled?: boolean };
type Output = {
  messages: { id: string; sequenceId: string; topic: string; title: string | null; message: string; priority: number; tags: string[]; openUrl: string | null; fileUrl: string | null; at: string }[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const time = input.since && input.since.includes("-") ? Date.parse(input.since) : NaN;
  const { bytes } = await call(ctx, "GET", `/${input.topic}/json`, {
    query: { poll: 1, since: Number.isNaN(time) ? (input.since ?? "all") : Math.floor(time / 1000), scheduled: input.scheduled ? 1 : undefined },
  });
  const lines = new TextDecoder().decode(bytes).split("\n").filter(Boolean).map((x) => JSON.parse(x));
  return { messages: lines.filter((x) => x.event === "message").map(messageOf) };
}
