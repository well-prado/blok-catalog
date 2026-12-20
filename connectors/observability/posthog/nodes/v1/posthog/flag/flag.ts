// posthog/flag@1: evaluates one feature flag for a distinctId (POST {apiBase}/flags?v=2, only that flag). A flag the
// project does not have, or one that is off, answers enabled false. A read: a lost answer is upstream_unavailable.
import { connectionOf, fail, post, type Ctx } from "../lib/client";

type Input = {
  key: string;
  distinctId: string;
  groups?: Record<string, string>;
  personProperties?: Record<string, unknown>;
  groupProperties?: Record<string, Record<string, unknown>>;
};
type Output = { key: string; enabled: boolean; variant: string | null; payload?: string; reason?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { apiKey, base } = connectionOf(ctx);
  if (!input.key) throw fail("invalid_input", "key is empty");
  if (!input.distinctId) throw fail("invalid_input", "distinctId is empty");
  const body = await post(
    `${base}/flags?v=2`,
    {
      api_key: apiKey,
      distinct_id: input.distinctId,
      flag_keys_to_evaluate: [input.key],
      ...(input.groups ? { groups: input.groups } : {}),
      ...(input.personProperties ? { person_properties: input.personProperties } : {}),
      ...(input.groupProperties ? { group_properties: input.groupProperties } : {}),
    },
    "upstream_unavailable",
  );
  if (Array.isArray(body?.quotaLimited) && body.quotaLimited.includes("feature_flags"))
    throw fail("quota_exceeded", "PostHog: the feature flag quota is spent");
  const flag = body?.flags?.[input.key];
  if (!flag) {
    if (body?.errorsWhileComputingFlags) throw fail("upstream_unavailable", "PostHog could not compute the flag");
    return { key: input.key, enabled: false, variant: null };
  }
  const out: Output = { key: input.key, enabled: flag.enabled === true, variant: typeof flag.variant === "string" ? flag.variant : null };
  const payload = flag.metadata?.payload;
  if (payload !== undefined && payload !== null) out.payload = typeof payload === "string" ? payload : JSON.stringify(payload);
  if (typeof flag.reason?.code === "string") out.reason = flag.reason.code;
  return out;
}
