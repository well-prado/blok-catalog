// github/get-issue@1: Reads an issue or pull request by number.
import { call, type Ctx, at, issueOf } from "../lib/client.ts";

type Input = { owner: string; repo: string; number: number };
type Output = {
  issue: { number: number; title: string; state: "open" | "closed"; body: string; author: string | null; labels: string[]; assignees: string[]; isPullRequest: boolean; comments: number; url: string; createdAt: string; updatedAt: string; closedAt: string | null };
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `${at(input)}/issues/${input.number}`);
  return { issue: issueOf(data) };
}
