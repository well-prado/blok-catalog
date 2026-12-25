// opsgenie/create-alert@1: Opens an alert, or adds to the open one with the same alias.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  message: string;
  alias?: string;
  description?: string;
  priority?: "P1" | "P2" | "P3" | "P4" | "P5";
  responders?: ({ type: "team" | "user" | "escalation" | "schedule"; id?: string; name?: string; username?: string })[];
  visibleTo?: ({ type: "team" | "user" | "escalation" | "schedule"; id?: string; name?: string; username?: string })[];
  tags?: string[];
  actions?: string[];
  details?: Record<string, unknown>;
  entity?: string;
  source?: string;
  user?: string;
  note?: string;
};
type Output = {
  alias: string;
  requestId: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const alias = input.alias ?? ctx.stepKey ?? crypto.randomUUID();
  const { data } = await call(ctx, "POST", "/v2/alerts", { json: { ...input, alias } });
  return { alias, requestId: data?.requestId ?? "" };
}
