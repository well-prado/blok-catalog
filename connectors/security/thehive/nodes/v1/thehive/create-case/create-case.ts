// thehive/create-case@1: Opens a case.
// TheHive takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  title: string;
  description: string;
  severity?: "low" | "medium" | "high" | "critical";
  tags?: string[];
  assignee?: string;
  caseTemplate?: string;
  tasks?: string[];
};
type Output = { status: "created" | "maybe_created"; id?: string; number?: number };

const SEVERITY = { low: 1, medium: 2, high: 3, critical: 4 };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/api/v1/case", {
    json: {
      title: input.title, description: input.description, severity: SEVERITY[input.severity ?? "medium"], tags: input.tags, assignee: input.assignee,
      caseTemplate: input.caseTemplate, tasks: input.tasks?.map((title) => ({ title })),
    },
    write: true,
  });
  return { status: "created", id: data._id, number: data.number };
}
