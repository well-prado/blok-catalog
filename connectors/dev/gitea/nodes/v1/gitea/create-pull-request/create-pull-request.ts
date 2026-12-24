// gitea/create-pull-request@1: Opens a pull request; one that is open for the same branches is conflict.
import { call, type Ctx, at, labelIds } from "../lib/client.ts";

type Input = {
  repo: string;
  title: string;
  sourceBranch: string;
  targetBranch: string;
  body?: string;
  labels?: string[];
  assignees?: string[];
  reviewers?: string[];
};
type Output = { number: number; url: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const labels = await labelIds(ctx, input.repo, input.labels);
  const { data } = await call(ctx, "POST", at(input.repo, "/pulls"), {
    json: { title: input.title, head: input.sourceBranch, base: input.targetBranch, body: input.body, labels, assignees: input.assignees, reviewers: input.reviewers },
  });
  return { number: data.number, url: data.html_url };
}
