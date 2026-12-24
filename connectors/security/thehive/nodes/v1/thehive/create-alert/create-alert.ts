// thehive/create-alert@1: Raises an alert with what was seen.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  type: string;
  source: string;
  sourceRef: string;
  title: string;
  description: string;
  severity?: "low" | "medium" | "high" | "critical";
  tags?: string[];
  observables?: { dataType: string; data: string; ioc?: boolean; message?: string }[];
  caseTemplate?: string;
};
type Output = { id: string; status: string };

const SEVERITY = { low: 1, medium: 2, high: 3, critical: 4 };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", "/api/v1/alert", {
    json: {
      type: input.type, source: input.source, sourceRef: input.sourceRef, title: input.title, description: input.description, severity: SEVERITY[input.severity ?? "medium"],
      tags: input.tags, observables: input.observables, caseTemplate: input.caseTemplate,
    },
  });
  return { id: data._id, status: data.status };
}
