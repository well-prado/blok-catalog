// posthog/capture@1: records one product event in PostHog (POST {apiBase}/i/v0/e/). The event's uuid is ctx.stepKey
// turned into a UUID, so a retried step records one event. The project key comes only from the posthog connection.
import { capture, type Ctx } from "../lib/client";

type Input = { event: string; distinctId: string; properties?: Record<string, unknown>; timestamp?: string; groups?: Record<string, string> };

export default async function execute(input: Input, ctx: Ctx): Promise<{ accepted: true; uuid: string }> {
  const properties = { ...input.properties, ...(input.groups ? { $groups: input.groups } : {}) };
  const uuid = await capture(ctx, input.event, input.distinctId, properties, input.timestamp);
  return { accepted: true, uuid };
}
