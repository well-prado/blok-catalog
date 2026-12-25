// pusher-beams/publish@1: Publishes a notification to every device subscribed to one of the interests, or to every device of the users: give one of the two, and what to send in web, fcm or apns.
// A step that has started before sends nothing and answers maybe_sent: a second call could send it twice.
import { call, connection, fail, type Ctx } from "../lib/client.ts";

// A platform's payload, as Beams takes it.
type Payload = Record<string, unknown> & { notification?: Record<string, unknown> };
type Input = {
  interests?: string[];
  users?: string[];
  title?: string;
  body?: string;
  web?: Payload;
  fcm?: Payload;
  apns?: Payload;
  webhookUrl?: string;
};
type Output = {
  status: "sent" | "maybe_sent";
  publishId?: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  if (!input.interests === !input.users) throw fail("invalid_input", "give interests or users, one of the two; nothing was sent");
  if (input.users && input.webhookUrl) throw fail("invalid_input", "webhookUrl works with interests only; nothing was sent");
  const shown = input.title === undefined && input.body === undefined ? undefined : { title: input.title, body: input.body };
  const over = (p?: Payload) => (shown || p ? { ...p, ...((shown || p?.notification) && { notification: { ...shown, ...p?.notification } }) } : undefined);
  const aps = input.apns?.aps as Payload | undefined;
  const apns = shown || input.apns ? { ...input.apns, ...((shown || aps) && { aps: { ...(shown && { alert: shown }), ...aps } }) } : undefined;
  const payload = { web: over(input.web), fcm: over(input.fcm), apns };
  if (!payload.web && !payload.fcm && !payload.apns) throw fail("invalid_input", "give a title, a body, web, fcm or apns; nothing was sent");
  const instance = encodeURIComponent(connection(ctx).instanceId!);
  const { data } = await call(ctx, "POST", `/publish_api/v1/instances/${instance}/publishes/${input.users ? "users" : "interests"}`, {
    json: { interests: input.interests, users: input.users, webhookUrl: input.webhookUrl, ...payload },
    write: true,
  });
  return { status: "sent", publishId: data?.publishId };
}
