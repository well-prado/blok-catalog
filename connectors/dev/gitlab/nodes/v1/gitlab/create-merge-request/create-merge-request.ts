// gitlab/create-merge-request@1: Opens a merge request. A repeat between the same branches is refused, so a step
// that starts again never opens two.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  project: string;
  title: string;
  sourceBranch: string;
  targetBranch: string;
  description?: string;
  labels?: string[];
  assigneeIds?: number[];
  reviewerIds?: number[];
  removeSourceBranch?: boolean;
  squash?: boolean;
};
type Output = { iid: number; url: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "POST", `/api/v4/projects/${encodeURIComponent(input.project)}/merge_requests`, {
    json: {
      title: input.title, source_branch: input.sourceBranch, target_branch: input.targetBranch, description: input.description, labels: input.labels?.join(","),
      assignee_ids: input.assigneeIds, reviewer_ids: input.reviewerIds, remove_source_branch: input.removeSourceBranch, squash: input.squash,
    },
  });
  return { iid: data.iid, url: data.web_url };
}
