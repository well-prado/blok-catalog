// github/delete-file@1: Deletes a file with one commit.
import { call, fail, type Ctx, at, filePath } from "../lib/client.ts";

type Input = { owner: string; repo: string; path: string; message: string; branch?: string; sha?: string };
type Output = { deleted: boolean; commit: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const path = `${at(input)}/contents/${filePath(input.path)}`;
  try {
    const sha = input.sha ?? (await call(ctx, "GET", path, { query: { ref: input.branch } })).data.sha;
    if (!sha) throw fail("invalid_input", `${input.path} is a folder`);
    const { data } = await call(ctx, "DELETE", path, { json: { message: input.message, sha, branch: input.branch }, write: true });
    return { deleted: true, commit: data.commit.sha };
  } catch (e: any) {
    if (e?.code === "not_found") return { deleted: false, commit: null };
    throw e;
  }
}
