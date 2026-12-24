// gitlab/create-issue@1: Opens an issue in a project.
// GitLab takes no idempotency key, so a step that has started before does nothing and answers maybe_created.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  project: string;
  title: string;
  description?: string;
  labels?: string[];
  assigneeIds?: number[];
  dueDate?: string;
  confidential?: boolean;
};
type Output = { status: "created" | "maybe_created"; iid?: number; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_created" };
  const { data } = await call(ctx, "POST", `/api/v4/projects/${encodeURIComponent(input.project)}/issues`, {
    json: {
      title: input.title, description: input.description, labels: input.labels?.join(","), assignee_ids: input.assigneeIds,
      due_date: input.dueDate, confidential: input.confidential,
    },
    write: true,
  });
  return { status: "created", iid: data.iid, url: data.web_url };
}
