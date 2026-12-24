// pipedrive/create-organization@1: Adds a company.
// Pipedrive takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, defined, ownAndCustom, type Ctx } from "../lib/pipedrive.ts";

type Input = { name: string; ownerId?: number; address?: string; website?: string; fields?: Record<string, unknown> };
type Output = { status: "created" | "maybe_created"; orgId?: number };

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "not_found", "conflict", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const body = defined({ ...ownAndCustom(input.fields), name: input.name, owner_id: input.ownerId, address: input.address && { value: input.address }, website: input.website });
  const org = await call(ctx, "POST", "/api/v2/organizations", ERRORS, { body });
  return { status: "created", orgId: org.id };
}
