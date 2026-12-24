// gitlab/get-file@1: Reads a file of a repository, 5 MB at most.
import { call, fail, type Ctx } from "../lib/client.ts";

type Input = { project: string; path: string; ref?: string };
type Output = { contentBase64: string; text: string | null; size: number; lastCommitId: string };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `/api/v4/projects/${encodeURIComponent(input.project)}/repository/files/${encodeURIComponent(input.path)}`, { query: { ref: input.ref ?? "HEAD" } });
  if (data.size > 5 * 1024 * 1024) throw fail("invalid_input", `${input.path} is over 5 MB`);
  let text: string | null = null;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(data.content, "base64"));
  } catch {} // a picture, a PDF
  return { contentBase64: data.content, text, size: data.size, lastCommitId: data.last_commit_id };
}
