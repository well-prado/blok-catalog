// taiga/update-user-story@1: Taiga wants the version it changes, so the story is read first; somebody else's
// change in between is invalid_input.
import { call, type Ctx, storyOf } from "../lib/client.ts";

type Input = {
  id: string;
  subject?: string;
  description?: string;
  statusId?: number;
  assignedTo?: number | null;
  milestoneId?: number | null;
  tags?: string[];
  comment?: string;
};
type Output = {
  story: { id: string; ref: number; subject: string; projectId: string; statusId: string | null; status: string | null; closed: boolean; assignedTo: string | null; tags: string[] };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = `/userstories/${encodeURIComponent(input.id)}`;
  const { version } = (await call(ctx, "GET", path)).data;
  const { data } = await call(ctx, "PATCH", path, {
    json: {
      version, subject: input.subject, description: input.description, status: input.statusId, assigned_to: input.assignedTo, milestone: input.milestoneId, tags: input.tags, comment: input.comment,
    },
  });
  return { story: storyOf(data) };
}
