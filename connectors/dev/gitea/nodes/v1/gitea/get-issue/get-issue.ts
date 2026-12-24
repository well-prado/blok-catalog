// gitea/get-issue@1: Reads an issue, or a pull request's text and state.
import { call, type Ctx, at, issueOf } from "../lib/client.ts";

type Input = { repo: string; number: number };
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
  return issueOf((await call(ctx, "GET", at(input.repo, `/issues/${input.number}`))).data);
}
