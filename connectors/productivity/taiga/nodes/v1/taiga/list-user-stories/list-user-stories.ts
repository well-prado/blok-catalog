// taiga/list-user-stories@1: Lists a project's user stories.
import { call, type Ctx, storyOf } from "../lib/client.ts";

type Input = {
  projectId: number;
  statusId?: number;
  assignedTo?: number;
  milestoneId?: number;
  tags?: string;
  closed?: boolean;
  page?: number;
};
type Output = {
  stories: { id: string; ref: number; subject: string; projectId: string; statusId: string | null; status: string | null; closed: boolean; assignedTo: string | null; tags: string[] }[];
  total: number;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data, headers } = await call(ctx, "GET", "/userstories", {
    query: {
      project: input.projectId, status: input.statusId, assigned_to: input.assignedTo, milestone: input.milestoneId, tags: input.tags, status__is_closed: input.closed, page: input.page,
    },
  });
  return { stories: data.map(storyOf), total: Number(headers.get("x-pagination-count") ?? data.length) };
}
