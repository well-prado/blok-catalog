// pagerduty/trigger-alert@1: Opens an alert, or adds to the open one with the same dedupKey.
import { call, connection, type Ctx } from "../lib/client.ts";

type Input = {
  summary: string;
  source: string;
  severity: "critical" | "error" | "warning" | "info";
  dedupKey?: string;
  component?: string;
  group?: string;
  class?: string;
  details?: Record<string, unknown>;
  links?: { href: string; text?: string }[];
  timestamp?: string;
};
type Output = { dedupKey: string; message: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/v2/enqueue", {
    json: {
      routing_key: connection(ctx).routingKey, event_action: "trigger", dedup_key: input.dedupKey ?? ctx.stepKey ?? undefined, links: input.links,
      payload: {
        summary: input.summary, source: input.source, severity: input.severity, component: input.component, group: input.group,
        class: input.class, custom_details: input.details, timestamp: input.timestamp,
      },
    },
  });
  return { dedupKey: data.dedup_key, message: data.message };
}
