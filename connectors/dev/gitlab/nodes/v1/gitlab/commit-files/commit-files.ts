// gitlab/commit-files@1: Creates, changes, moves or deletes files in one commit.
// GitLab takes no idempotency key, so a step that has started before does nothing and answers maybe_committed.
import { call, type Ctx } from "../lib/client.ts";

type Input = {
  project: string;
  branch: string;
  message: string;
  files: { action: "create" | "update" | "delete" | "move"; path: string; text?: string; contentBase64?: string; from?: string }[];
  newBranchFrom?: string;
};
type Output = { status: "committed" | "maybe_committed"; commitId?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_committed" };
  const actions = input.files.map((f) => ({
    action: f.action, file_path: f.path, previous_path: f.from, content: f.contentBase64 ?? f.text, encoding: f.contentBase64 === undefined ? undefined : "base64",
  }));
  const { data } = await call(ctx, "POST", `/api/v4/projects/${encodeURIComponent(input.project)}/repository/commits`, {
    json: { branch: input.branch, start_branch: input.newBranchFrom, commit_message: input.message, actions }, write: true,
  });
  return { status: "committed", commitId: data.id, url: data.web_url };
}
