// gitea/create-issue@1: Opens an issue.
// Gitea takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx, at, labelIds } from "../lib/client.ts";

type Input = {
  repo: string;
  title: string;
  body?: string;
  labels?: string[];
  assignees?: string[];
  dueDate?: string;
};
type Output = { status: "created" | "maybe_created"; number?: number; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const labels = await labelIds(ctx, input.repo, input.labels);
  const { data } = await call(ctx, "POST", at(input.repo, "/issues"), {
    json: { title: input.title, body: input.body, labels, assignees: input.assignees, due_date: input.dueDate && (input.dueDate.length === 10 ? `${input.dueDate}T00:00:00Z` : input.dueDate) }, write: true,
  });
  return { status: "created", number: data.number, url: data.html_url };
}
