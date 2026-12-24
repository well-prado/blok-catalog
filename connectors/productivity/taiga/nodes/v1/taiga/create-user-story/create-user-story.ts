// taiga/create-user-story@1: Adds a user story to a project.
// Taiga takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, storyOf } from "../lib/client.ts";

type Input = {
  projectId: number;
  subject: string;
  description?: string;
  statusId?: number;
  assignedTo?: number;
  milestoneId?: number;
  tags?: string[];
};
type Output = {
  status: "created" | "maybe_created";
  story?: { id: string; ref: number; subject: string; projectId: string; statusId: string | null; status: string | null; closed: boolean; assignedTo: string | null; tags: string[] };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", "/userstories", {
    json: {
      project: input.projectId, subject: input.subject, description: input.description, status: input.statusId, assigned_to: input.assignedTo, milestone: input.milestoneId, tags: input.tags,
    },
    write: true,
  });
  return { status: "created", story: storyOf(data) };
}
