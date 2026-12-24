// gitea/update-issue@1: Changes an issue: its text, state, people or labels.
import { call, type Ctx, at, issueOf, labelIds } from "../lib/client.ts";

type Input = {
  repo: string;
  number: number;
  title?: string;
  body?: string;
  state?: "open" | "closed";
  assignees?: string[];
  labels?: string[];
};
type Output = {
  number: number;
  title: string;
  body: string;
  state: string;
  labels: string[];
  assignees: string[];
  author: string;
  dueDate: string | null;
  url: string;
  createdAt: string;
  updatedAt: string;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = at(input.repo, `/issues/${input.number}`);
  if (input.labels) await call(ctx, "PUT", `${path}/labels`, { json: { labels: await labelIds(ctx, input.repo, input.labels) } });
  const { data } = await call(ctx, "PATCH", path, { json: { title: input.title, body: input.body, state: input.state, assignees: input.assignees } });
  return issueOf(data);
}
