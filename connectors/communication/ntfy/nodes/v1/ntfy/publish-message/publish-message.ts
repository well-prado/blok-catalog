// ntfy/publish-message@1: Sends a notification to whoever follows a topic, now or later.
// ntfy takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = {
  topic: string;
  message: string;
  title?: string;
  priority?: number;
  tags?: string[];
  sequenceId?: string;
  markdown?: boolean;
  openUrl?: string;
  fileUrl?: string;
  sendAt?: string;
  buttons?: { label: string; url: string }[];
};
type Output = { status: "sent" | "maybe_sent"; id?: string; sequenceId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const sendAt = input.sendAt ? Date.parse(input.sendAt) : null;
  if (Number.isNaN(sendAt)) throw fail("invalid_input", "sendAt is not an ISO time");
  const { data } = await call(ctx, "POST", "/", {
    json: {
      topic: input.topic, message: input.message, title: input.title, priority: input.priority, tags: input.tags, sequence_id: input.sequenceId, markdown: input.markdown,
      click: input.openUrl, attach: input.fileUrl, delay: sendAt === null ? undefined : String(Math.floor(sendAt / 1000)),
      actions: input.buttons?.map((x) => ({ action: "view", label: x.label, url: x.url })),
    },
    write: true,
  });
  return { status: "sent", id: data.id, sequenceId: data.sequence_id ?? data.id };
}
