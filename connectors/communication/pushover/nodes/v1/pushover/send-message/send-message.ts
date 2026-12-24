// pushover/send-message@1: Sends a notification. An emergency one repeats until someone acknowledges it.
// Pushover takes no idempotency key, so a step that has started before does nothing and answers maybe_sent.
import { call, connection, type Ctx } from "../lib/client.ts";

type Input = {
  message: string;
  title?: string;
  priority?: number;
  url?: string;
  urlTitle?: string;
  sound?: string;
  device?: string;
  html?: boolean;
  ttlSeconds?: number;
  retrySeconds?: number;
  expireSeconds?: number;
};
type Output = { status: "sent" | "maybe_sent"; requestId?: string; receipt?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { token, user } = connection(ctx);
  const emergency = input.priority === 2;
  const { data } = await call(ctx, "POST", "/1/messages.json", {
    json: {
      token, user, message: input.message, title: input.title, priority: input.priority, url: input.url, url_title: input.urlTitle, sound: input.sound, device: input.device,
      html: input.html ? 1 : undefined, ttl: input.ttlSeconds, retry: emergency ? (input.retrySeconds ?? 60) : undefined, expire: emergency ? (input.expireSeconds ?? 3600) : undefined,
    },
    write: true,
  });
  return { status: "sent", requestId: data.request, receipt: data.receipt };
}
