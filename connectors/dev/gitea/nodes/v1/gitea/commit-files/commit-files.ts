// gitea/commit-files@1: Writes and deletes files in one commit.
// Gitea takes no idempotency key, so a step that has started before does nothing and answers maybe_committed.
import { call, fail, type Ctx, at, files } from "../lib/client.ts";

type Input = {
  repo: string;
  message: string;
  files: { path: string; text?: string; contentBase64?: string; delete?: boolean }[];
  branch?: string;
  newBranch?: string;
};
type Output = { status: "committed" | "maybe_committed"; commit?: string; url?: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  if ((ctx.stepStarts ?? 1) > 1) return { status: "maybe_committed" };
  const changes = await Promise.all(input.files.map(async (x) => {
    if ([x.text !== undefined, x.contentBase64 !== undefined, x.delete === true].filter(Boolean).length !== 1) throw fail("invalid_input", `${x.path}: give text, contentBase64 or delete, one of them`);
    // To write over or delete a file Gitea wants the sha of the one that is there.
    const old = await call(ctx, "GET", at(input.repo, `/contents/${files(x.path)}`), { query: { ref: input.branch } }).then((r) => r.data.sha as string, (e) => {
      if (e.code === "not_found" && !x.delete) return undefined;
      throw e;
    });
    return x.delete ? { operation: "delete", path: x.path, sha: old }
      : { operation: old ? "update" : "create", path: x.path, sha: old, content: x.contentBase64 ?? Buffer.from(x.text!).toString("base64") };
  }));
  const { data } = await call(ctx, "POST", at(input.repo, "/contents"), { json: { message: input.message, branch: input.branch, new_branch: input.newBranch, files: changes }, write: true });
  return { status: "committed", commit: data.commit.sha, url: data.commit.html_url };
}
