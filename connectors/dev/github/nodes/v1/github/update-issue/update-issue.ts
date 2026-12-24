// github/update-issue@1: Changes an issue's title, text, state, labels or people. Only what is given changes;
// labels and assignees replace the old ones.
import { call, type Ctx, at, issueOf } from "../lib/client.ts";

type Input = {
  owner: string;
  repo: string;
  number: number;
  title?: string;
  body?: string;
  state?: "open" | "closed";
  stateReason?: "completed" | "not_planned" | "duplicate" | "reopened";
  labels?: string[];
  assignees?: string[];
};
type Output = {
  issue: { number: number; title: string; state: "open" | "closed"; body: string; author: string | null; labels: string[]; assignees: string[]; isPullRequest: boolean; comments: number; url: string; createdAt: string; updatedAt: string; closedAt: string | null };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "PATCH", `${at(input)}/issues/${input.number}`, {
    json: { title: input.title, body: input.body, state: input.state, state_reason: input.stateReason, labels: input.labels, assignees: input.assignees },
  });
  return { issue: issueOf(data) };
}
