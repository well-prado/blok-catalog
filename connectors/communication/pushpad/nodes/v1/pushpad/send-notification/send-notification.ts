// pushpad/send-notification@1: Sends a web push notification now or at a time, to every subscriber, or only to the uids and tags given.
// A step that has started before sends nothing and answers maybe_sent: a second call could send it twice.
import { call, connection, type Ctx } from "../lib/client.ts";

type Input = {
  body: string;
  title?: string;
  targetUrl?: string;
  iconUrl?: string;
  badgeUrl?: string;
  imageUrl?: string;
  ttlSeconds?: number;
  requireInteraction?: boolean;
  silent?: boolean;
  urgent?: boolean;
  starred?: boolean;
  customData?: string;
  actions?: { title: string; targetUrl?: string; icon?: string; action?: string }[];
  sendAt?: string;
  uids?: string[];
  tags?: string[];
  customMetrics?: string[];
};
type Output = {
  status: "sent" | "maybe_sent";
  id?: number;
  scheduled?: number;
  uids?: string[];
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_sent" };
  const { data } = await call(ctx, "POST", `/api/v1/projects/${encodeURIComponent(connection(ctx).projectId!)}/notifications`, {
    json: {
      notification: {
        body: input.body, title: input.title, target_url: input.targetUrl, icon_url: input.iconUrl, badge_url: input.badgeUrl, image_url: input.imageUrl,
        ttl: input.ttlSeconds, require_interaction: input.requireInteraction, silent: input.silent, urgent: input.urgent, starred: input.starred,
        custom_data: input.customData, send_at: input.sendAt, custom_metrics: input.customMetrics,
        actions: input.actions?.map((a) => ({ title: a.title, target_url: a.targetUrl, icon: a.icon, action: a.action })),
      },
      uids: input.uids, tags: input.tags,
    },
    write: true,
  });
  return { status: "sent", id: data?.id, scheduled: data?.scheduled, uids: data?.uids };
}
