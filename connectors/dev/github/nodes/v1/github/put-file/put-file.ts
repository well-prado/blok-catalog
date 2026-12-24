// github/put-file@1: Creates or replaces a file with one commit. The same content again makes no commit.
import { call, fail, type Ctx, at, filePath } from "../lib/client.ts";
import { createHash } from "node:crypto";

type Input = {
  owner: string;
  repo: string;
  path: string;
  content: string;
  encoding?: "text" | "base64";
  message: string;
  branch?: string;
  sha?: string;
};
type Output = { changed: boolean; sha: string; commit: string | null };

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const bytes = Buffer.from(input.content, input.encoding === "base64" ? "base64" : "utf8");
  const same = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex"); // git's own name for these bytes
  const path = `${at(input)}/contents/${filePath(input.path)}`;
  let old = input.sha;
  try {
    const { data } = await call(ctx, "GET", path, { query: { ref: input.branch } });
    if (Array.isArray(data)) throw fail("invalid_input", `${input.path} is a folder`);
    if (data.sha === same) return { changed: false, sha: same, commit: null };
    old ??= data.sha;
  } catch (e: any) {
    if (e?.code !== "not_found") throw e;
  }
  const { data } = await call(ctx, "PUT", path, {
    json: { message: input.message, content: bytes.toString("base64"), branch: input.branch, sha: old }, write: true,
  });
  return { changed: true, sha: data.content.sha, commit: data.commit.sha };
}
