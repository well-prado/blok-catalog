// posthog/identify@1: sets a person's properties in PostHog with an $identify event ($set, $set_once), and with
// anonymousId merges the anonymous visitor into the person. Same endpoint and uuid rule as posthog/capture@1.
import { capture, fail, type Ctx } from "../lib/client";

type Input = { distinctId: string; set?: Record<string, unknown>; setOnce?: Record<string, unknown>; anonymousId?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<{ accepted: true; uuid: string }> {
  if (input.anonymousId !== undefined && input.anonymousId === input.distinctId)
    throw fail("invalid_input", "anonymousId must differ from distinctId");
  const properties: Record<string, unknown> = {};
  if (input.set) properties.$set = input.set;
  if (input.setOnce) properties.$set_once = input.setOnce;
  if (input.anonymousId) properties.$anon_distinct_id = input.anonymousId;
  const uuid = await capture(ctx, "$identify", input.distinctId, properties);
  return { accepted: true, uuid };
}
