// github/get-file@1: Reads a file of a repository, 1 MB at most, as text or base64.
import { call, fail, type Ctx, at, filePath } from "../lib/client.ts";

type Input = { owner: string; repo: string; path: string; ref?: string };
type Output = {
  path: string;
  sha: string;
  size: number;
  encoding: "text" | "base64";
  content: string;
  url: string | null;
};

export default async function execute(input: Input, ctx: Ctx): Promise<Output> {
  const { data } = await call(ctx, "GET", `${at(input)}/contents/${filePath(input.path)}`, { query: { ref: input.ref } });
  if (data?.type !== "file") throw fail("invalid_input", `${input.path} is a ${Array.isArray(data) ? "folder" : data?.type}, not a file`);
  if (data.encoding !== "base64") throw fail("invalid_input", `${input.path} is over 1 MB`);
  const bytes = Buffer.from(data.content, "base64");
  const text = bytes.toString("utf8");
  const isText = Buffer.from(text, "utf8").equals(bytes);
  return {
    path: data.path, sha: data.sha, size: data.size, encoding: isText ? "text" : "base64", content: isText ? text : bytes.toString("base64"),
    url: data.html_url ?? null,
  };
}
