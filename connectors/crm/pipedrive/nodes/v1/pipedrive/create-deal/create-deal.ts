// pipedrive/create-deal@1: creates a deal (POST /api/v2/deals). Pipedrive takes no idempotency key, so a step that has
// started before (ctx.stepStarts > 1: a crash or a timeout after it began) creates nothing and answers maybe_created.
import { type Ctx, call, connection, defined, fail, ownAndCustom } from "../lib/pipedrive.ts";

type Input = {
  title: string;
  value?: number;
  currency?: string;
  personId?: number;
  orgId?: number;
  pipelineId?: number;
  stageId?: number;
  ownerId?: number;
  status?: "open" | "won" | "lost";
  expectedCloseDate?: string;
  fields?: Record<string, unknown>;
};
type Output = {
  status: "created" | "maybe_created";
  title: string;
  dealId?: number;
  pipelineId?: number | null;
  stageId?: number | null;
  addTime?: string | null;
};

const ERRORS = ["invalid_input", "unauthorized", "forbidden", "provider_rejected", "quota_exceeded", "rate_limited", "upstream_unavailable", "timeout"];

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  connection(ctx);
  if (!input.title.trim()) throw fail("invalid_input", "a deal needs a title");
  if (input.currency !== undefined && !/^[A-Z]{3}$/.test(input.currency)) throw fail("invalid_input", `"${input.currency}" is not an ISO 4217 currency code`);
  if (input.expectedCloseDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(input.expectedCloseDate))
    throw fail("invalid_input", "expectedCloseDate must be YYYY-MM-DD");
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created", title: input.title };

  const d = await call(ctx, "POST", "/api/v2/deals", ERRORS, {
    body: defined({
      ...ownAndCustom(input.fields),
      title: input.title,
      value: input.value,
      currency: input.currency,
      person_id: input.personId,
      org_id: input.orgId,
      pipeline_id: input.pipelineId,
      stage_id: input.stageId,
      owner_id: input.ownerId,
      status: input.status,
      expected_close_date: input.expectedCloseDate,
    }),
  });
  return { status: "created", title: d.title ?? input.title, dealId: d.id, pipelineId: d.pipeline_id ?? null, stageId: d.stage_id ?? null, addTime: d.add_time ?? null };
}
